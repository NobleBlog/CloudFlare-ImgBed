import { getFTPConnector } from './ftpSocket.js';

const encoder = new TextEncoder();
const TIMEOUT = 30_000;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SECURITY_MODES = new Set(['none', 'explicit', 'implicit']);

function validatePath(path) {
    if (!path || CONTROL_CHARS.test(path) || path.includes('\\') ||
        path.split('/').some(part => part === '.' || part === '..')) {
        throw new Error('Invalid FTP path');
    }
    return path;
}

export function normalizeFTPChannel(channel) {
    const name = String(channel.name ?? '').trim();
    const address = new URL(channel.baseUrl);
    const secure = channel.secure || (address.protocol === 'ftps:' ? 'explicit' : 'none');
    if (!name || CONTROL_CHARS.test(name) || !['ftp:', 'ftps:'].includes(address.protocol) || !address.hostname ||
        address.username || address.password || address.search || address.hash ||
        !SECURITY_MODES.has(secure) || (address.protocol === 'ftps:' && secure === 'none') ||
        address.port === '0') {
        throw new Error('Invalid FTP channel name, URL or TLS mode');
    }
    validatePath(decodeURIComponent(address.pathname) || '/');
    const username = String(channel.username ?? 'anonymous');
    const password = String(channel.password ?? '');
    if (CONTROL_CHARS.test(username) || CONTROL_CHARS.test(password)) throw new Error('Invalid FTP credentials');
    return { ...channel, name, type: 'ftp', baseUrl: address.href, secure, username, password };
}

function isMissing(error) {
    return error.code === 550 && /no such file|not found|does not exist|cannot find/i.test(error.message);
}

function closeSocket(socket) {
    if (socket) Promise.resolve(socket.close()).catch(() => {});
}

function withTimeout(promise) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('FTP socket timed out')), TIMEOUT); }),
    ]).finally(() => clearTimeout(timer));
}

class FTPConnection {
    constructor(connect, channel) {
        this.connect = connect;
        const url = new URL(channel.baseUrl);
        this.hostname = url.hostname.replace(/^\[|\]$/g, '');
        this.port = Number(url.port || (channel.secure === 'implicit' ? 990 : 21));
        this.channel = channel;
        this.stage = 'connection';
    }

    useSocket(socket) {
        this.socket = socket;
        socket.closed?.catch(() => {});
        this.reader = socket.readable.getReader();
        this.writer = socket.writable.getWriter();
        this.decoder = new TextDecoder();
        this.buffer = '';
    }

    async open() {
        const { secure, username, password } = this.channel;
        const transport = { explicit: 'starttls', implicit: 'on', none: 'off' }[secure];
        if (secure === 'implicit') this.stage = 'tls';
        this.useSocket(this.connect({ hostname: this.hostname, port: this.port }, { secureTransport: transport }));
        await withTimeout(this.socket.opened);
        const greeting = await this.reply();
        if (greeting.code === 120) await this.expect(null, [220]);
        else this.check(greeting, [220]);
        if (secure === 'explicit') {
            this.stage = 'tls';
            await this.expect('AUTH TLS', [234]);
            this.reader.releaseLock();
            this.writer.releaseLock();
            this.useSocket(this.socket.startTls());
            await withTimeout(this.socket.opened);
        }
        this.stage = 'login';
        const login = await this.expect(`USER ${username}`, [230, 331]);
        if (login.code === 331) await this.expect(`PASS ${password}`, [230, 202]);
        this.stage = 'session';
        await this.expect('TYPE I', [200]);
        if (secure !== 'none') {
            await this.expect('PBSZ 0', [200]);
            await this.expect('PROT P', [200]);
        }
    }

    async readLine() {
        while (!this.buffer.includes('\r\n')) {
            const { value, done } = await this.reader.read();
            if (done) throw new Error('FTP control connection closed');
            this.buffer += this.decoder.decode(value, { stream: true });
            if (this.buffer.length > 64 * 1024) throw new Error('FTP reply is too large');
        }
        const index = this.buffer.indexOf('\r\n');
        const line = this.buffer.slice(0, index);
        this.buffer = this.buffer.slice(index + 2);
        return line;
    }

    async reply() {
        return withTimeout((async () => {
            const first = await this.readLine();
            const match = /^(\d{3})([ -])/.exec(first);
            if (!match) throw new Error('Invalid FTP reply');
            let last = first;
            if (match[2] === '-') {
                for (let lines = 0; lines < 256; lines++) {
                    last = await this.readLine();
                    if (last.startsWith(`${match[1]} `)) break;
                }
                if (!last.startsWith(`${match[1]} `)) throw new Error('FTP reply is too large');
            }
            return { code: Number(match[1]), message: last.slice(4) };
        })());
    }

    check(reply, codes) {
        if (!codes.includes(reply.code)) {
            const error = new Error(reply.message);
            error.code = reply.code;
            throw error;
        }
        return reply;
    }

    async expect(command, codes) {
        if (command) await withTimeout(this.writer.write(encoder.encode(`${command}\r\n`)));
        return this.check(await this.reply(), codes);
    }

    async passive() {
        const response = await this.expect('EPSV', [229, 500, 501, 502, 504, 522]);
        let port;
        if (response.code === 229) {
            port = Number(/\((.)\1\1(\d+)\1\)/.exec(response.message)?.[2]);
        } else {
            const { message } = await this.expect('PASV', [227]);
            const parts = /\((\d{1,3}(?:,\d{1,3}){5})\)/.exec(message)?.[1].split(',').map(Number);
            if (parts?.every(part => part <= 255)) port = parts[4] * 256 + parts[5];
        }
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid FTP passive port');
        // Keep both connections on the configured origin, regardless of the PASV address.
        const options = { secureTransport: this.channel.secure === 'none' ? 'off' : 'on', allowHalfOpen: true };
        if (this.socket.session) options.session = this.socket.session();
        const data = this.connect({ hostname: this.hostname, port }, options);
        data.opened.catch(() => {});
        data.closed?.catch(() => {});
        return data;
    }

    close() { closeSocket(this.socket); }
}

export class FTPAPI {
    constructor(channel, runtime) {
        this.channel = normalizeFTPChannel(channel);
        this.runtime = runtime;
        this.root = decodeURIComponent(new URL(this.channel.baseUrl).pathname).replace(/\/+$/, '');
    }

    path(path) {
        validatePath(path);
        if (path.startsWith('/') || path.split('/').some(part => !part)) throw new Error('Invalid FTP file key');
        return `${this.root}/${path}`;
    }

    async withConnection(operation, mapError) {
        const connection = new FTPConnection(await getFTPConnector(this.runtime), this.channel);
        try {
            await connection.open();
            return await operation(connection);
        } catch (error) {
            throw mapError ? mapError(error, connection.stage) : error;
        } finally {
            connection.close();
        }
    }

    async ensureDirectory(connection, destination) {
        const components = destination.split('/').filter(Boolean).slice(0, -1);
        let directory = '';
        for (const component of components) {
            directory += `/${component}`;
            const result = await connection.expect(`CWD ${directory}`, [250, 550]);
            if (result.code !== 250) {
                await connection.expect(`MKD ${directory}`, [257, 550]);
                await connection.expect(`CWD ${directory}`, [250]);
            }
        }
    }

    async putFile(key, file) {
        const path = this.path(key);
        const directoryEnd = path.lastIndexOf('/') + 1;
        const extensionStart = path.lastIndexOf('.');
        const extension = extensionStart > directoryEnd && extensionStart < path.length - 1 ? path.slice(extensionStart) : '';
        // Some FTP backends validate the extension when the temporary upload is committed.
        const temporary = `${path.slice(0, directoryEnd)}imgbed-upload-${crypto.randomUUID()}${extension}`;
        let started = false;
        try {
            await this.withConnection(async connection => {
                connection.stage = 'directory';
                if (this.channel.createDirectory !== false) await this.ensureDirectory(connection, path);
                connection.stage = 'data';
                const data = await connection.passive();
                try {
                    connection.stage = 'store';
                    started = true;
                    await connection.expect(`STOR ${temporary}`, [125, 150]);
                    connection.stage = 'data';
                    await withTimeout(data.opened);
                    connection.stage = 'transfer';
                    await file.stream().pipeTo(data.writable, { signal: AbortSignal.timeout(10 * 60_000) });
                    await connection.expect(null, [226, 250]);
                    connection.stage = 'rename';
                    await connection.expect(`RNFR ${temporary}`, [350]);
                    await connection.expect(`RNTO ${path}`, [250]);
                } finally {
                    closeSocket(data);
                }
            }, (error, stage) => Object.assign(new Error('FTP upload operation failed', { cause: error }), {
                ftpStage: stage,
                code: error?.code,
            }));
        } catch (error) {
            if (started) await this.withConnection(connection => connection.expect(`DELE ${temporary}`, [250, 550])).catch(() => {});
            throw error;
        }
    }

    async deleteFile(key) {
        try {
            await this.withConnection(connection => connection.expect(`DELE ${this.path(key)}`, [250]));
        } catch (error) {
            if (!isMissing(error)) throw error;
        }
        return true;
    }

    async moveFile(source, destination) {
        const from = this.path(source);
        const to = this.path(destination);
        return this.withConnection(async connection => {
            if (this.channel.createDirectory !== false) await this.ensureDirectory(connection, to);
            await connection.expect(`RNFR ${from}`, [350]);
            await connection.expect(`RNTO ${to}`, [250]);
        });
    }

    async getFile(key, { method = 'GET', range } = {}) {
        const path = this.path(key);
        const connection = new FTPConnection(await getFTPConnector(this.runtime), this.channel);
        let data;
        let streaming = false;
        function close() {
            closeSocket(data);
            connection.close();
        }
        try {
            await connection.open();
            const { message } = await connection.expect(`SIZE ${path}`, [213]);
            const size = Number(message);
            if (!/^\d+$/.test(message) || !Number.isSafeInteger(size)) throw new Error('Invalid FTP file size');
            const bytes = resolveRange(range, size);
            const headers = new Headers({ 'Accept-Ranges': 'bytes' });
            if (!bytes) {
                headers.set('Content-Range', `bytes */${size}`);
                return new Response(null, { status: 416, headers });
            }
            const { start, end } = bytes;
            let remaining = end - start + 1;
            headers.set('Content-Length', String(remaining));
            if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
            const status = range ? 206 : 200;
            if (method === 'HEAD' || size === 0) return new Response(null, { status, headers });

            data = await connection.passive();
            if (start) await connection.expect(`REST ${start}`, [350]);
            await connection.expect(`RETR ${path}`, [125, 150]);
            await withTimeout(data.opened);
            const reader = data.readable.getReader();
            const body = new ReadableStream({
                async pull(controller) {
                    try {
                        const { value, done } = await withTimeout(reader.read());
                        if (done && remaining) throw new Error('FTP download ended early');
                        if (value) {
                            const chunk = value.subarray(0, remaining);
                            controller.enqueue(chunk);
                            remaining -= chunk.byteLength;
                        }
                        if (!remaining) {
                            if (end === size - 1) await connection.expect(null, [226, 250]);
                            close();
                            controller.close();
                        }
                    } catch (error) {
                        close();
                        controller.error(error);
                    }
                },
                cancel: close,
            });
            streaming = true;
            return new Response(body, { status, headers });
        } catch (error) {
            if (isMissing(error) || (error.code === 550 && /is not retrievable\.?$/i.test(error.message))) {
                return new Response(null, { status: 404 });
            }
            throw error;
        } finally {
            if (!streaming) close();
        }
    }
}

function resolveRange(range, size) {
    if (!range) return { start: 0, end: size - 1 };
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
    if (!match || !size || (!match[1] && !match[2])) return null;
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    return start <= end ? { start, end } : null;
}
