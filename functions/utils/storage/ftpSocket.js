// Give Docker the same small socket interface as the Cloudflare runtime.
export async function getFTPConnector(runtime) {
    if (runtime !== 'node') return (await import('cloudflare:sockets')).connect;
    const [{ createConnection, isIP }, { connect: connectTLS, checkServerIdentity }] = await Promise.all([
        import('node:net'), import('node:tls'),
    ]);

    const tlsOptions = hostname => ({
        servername: isIP(hostname) ? undefined : hostname,
        checkServerIdentity: (_, certificate) => checkServerIdentity(hostname, certificate),
    });

    function wrap(socket, address, tls = false) {
        let failure;
        let wakeRead;
        const opened = new Promise((resolve, reject) => {
            socket.once(tls ? 'secureConnect' : 'connect', resolve);
            socket.once('error', reject);
            socket.once('close', () => reject(failure || new Error('FTP socket closed')));
        });
        opened.catch(() => {});
        socket.on('error', error => { failure = error; });
        socket.on('close', () => wakeRead?.());
        socket.setTimeout(30_000, () => socket.destroy(new Error('FTP socket timed out')));

        const readable = new ReadableStream({
            pull(controller) {
                return new Promise(resolve => {
                    const read = () => {
                        const chunk = socket.read();
                        if (!chunk && !socket.readableEnded && !socket.destroyed) return;
                        socket.off('readable', read);
                        socket.off('end', read);
                        wakeRead = undefined;
                        if (chunk) controller.enqueue(chunk);
                        else if (failure) controller.error(failure);
                        else controller.close();
                        resolve();
                    };
                    wakeRead = read;
                    socket.on('readable', read);
                    socket.on('end', read);
                    read();
                });
            },
            cancel() { socket.destroy(); },
        }, { highWaterMark: 0 });

        const writable = new WritableStream({
            write(chunk) {
                return new Promise((resolve, reject) => {
                    socket.write(chunk, error => error ? reject(error) : resolve());
                });
            },
            close() {
                return new Promise((resolve, reject) => {
                    socket.end(error => error ? reject(error) : resolve());
                });
            },
            abort() { socket.destroy(); },
        });

        return {
            opened, readable, writable,
            close() { socket.destroy(); },
            session() { return socket.getSession?.(); },
            startTls() {
                socket.setTimeout(0);
                return wrap(connectTLS({ socket, ...tlsOptions(address.hostname) }), address, true);
            },
        };
    }

    return (address, options) => {
        const endpoint = { host: address.hostname, port: address.port, allowHalfOpen: options.allowHalfOpen };
        if (options.secureTransport === 'on') {
            return wrap(connectTLS({ ...endpoint, ...tlsOptions(address.hostname), session: options.session }), address, true);
        }
        return wrap(createConnection(endpoint), address);
    };
}
