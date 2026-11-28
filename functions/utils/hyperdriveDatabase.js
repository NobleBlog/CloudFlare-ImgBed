import { Buffer } from 'node:buffer';

// Hyperdrive accepts the MySQL text protocol only. UTF-8 hex literals keep
// parameter values independent of quote escaping and the origin's SQL mode.
function sqlValue(value) {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'boolean') return value ? '1' : '0';
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string') {
        const hex = Buffer.from(value, 'utf8').toString('hex');
        return `CONVERT(X'${hex}' USING utf8mb4)`;
    }
    throw new TypeError('Unsupported database parameter');
}

export class HyperdriveDatabase {
    dialect = 'mariadb';

    constructor(binding) {
        this.binding = binding;
    }

    prepare(sql) {
        const parts = sql.split('?');
        const query = async (values) => {
            if (values.length !== parts.length - 1) throw new Error('Incorrect number of database parameters');
            const statement = parts.reduce((result, part, index) => result + sqlValue(values[index - 1]) + part);
            const { createConnection } = await import('mysql2/promise');
            const { host, user, password, database, port } = this.binding;
            const connection = await createConnection({
                host, user, password, database, port,
                disableEval: true,
                jsonStrings: true,
            });
            try {
                const [result] = await connection.query(statement);
                return result;
            } finally {
                await connection.end();
            }
        };
        const bind = (...values) => ({
            all: async () => ({ results: await query(values) }),
            first: async () => (await query(values))[0] ?? null,
            run: async () => ({ success: true, meta: { changes: (await query(values)).affectedRows } }),
        });
        return { bind, ...bind() };
    }
}
