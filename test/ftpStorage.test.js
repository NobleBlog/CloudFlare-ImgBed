import assert from 'node:assert/strict';
import { loadFunction } from './helpers/loadFunction.js';

async function ftpWithExtensionPolicy() {
    const commands = [];
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let storedPath;
    let reply;

    function connect({ port }) {
        if (port === 9900) {
            return {
                opened: Promise.resolve(),
                writable: new WritableStream({
                    close() {
                        const filename = storedPath.split('/').at(-1);
                        reply(/^[^.].*\.[^.]+$/.test(filename) ? '226 Transfer complete' : '550 Filename needs an extension');
                    },
                }),
                close() {},
            };
        }

        const responses = {
            AUTH: '234 Start TLS', USER: '331 Password required', PASS: '230 Logged in',
            TYPE: '200 Binary mode', PBSZ: '200 Buffer size set', PROT: '200 Data channel protected',
            CWD: '250 Directory accessible', EPSV: '229 Entering Extended Passive Mode (|||9900|)',
            STOR: '150 Starting transfer', RNFR: '350 Send destination', RNTO: '250 Renamed', DELE: '250 Removed',
        };
        return {
            opened: Promise.resolve(),
            readable: new ReadableStream({
                start(controller) {
                    reply = line => controller.enqueue(encoder.encode(`${line}\r\n`));
                    reply('220 FTP ready');
                },
            }),
            writable: new WritableStream({
                write(chunk) {
                    const command = decoder.decode(chunk).trim();
                    commands.push(command);
                    const verb = command.split(' ')[0];
                    if (verb === 'STOR') storedPath = command.slice(5);
                    reply(responses[verb] || '500 Unexpected command');
                },
            }),
            startTls() { return this; },
            close() {},
        };
    }

    const { FTPAPI } = await loadFunction('functions/utils/storage/ftpAPI.js', { getFTPConnector: async () => connect });
    return { ftp: new FTPAPI({ name: 'fixture', baseUrl: 'ftps://example.invalid/media' }), commands };
}

describe('FTP upload with server-side extension checks', () => {
    it('stores a temporary file with the final extension before renaming it', async () => {
        const { ftp, commands } = await ftpWithExtensionPolicy();
        await ftp.putFile('album/sample image.PNG', new Blob(['image']));
        const store = commands.find(command => command.startsWith('STOR '));
        assert.match(store, /^STOR \/media\/album\/imgbed-upload-[0-9a-f-]+\.PNG$/);
        assert.ok(commands.includes(`RNFR ${store.slice(5)}`));
        assert.ok(commands.includes('RNTO /media/album/sample image.PNG'));
    });

    it('cleans up an upload the remote server refuses to finish', async () => {
        const { ftp, commands } = await ftpWithExtensionPolicy();
        await assert.rejects(ftp.putFile('media.v1/file-without-extension', new Blob(['file'])), { code: 550, ftpStage: 'transfer' });
        const store = commands.find(command => command.startsWith('STOR '));
        assert.ok(commands.includes(`DELE ${store.slice(5)}`));
        assert.ok(!commands.some(command => command.startsWith('RNTO ')));
    });
});
