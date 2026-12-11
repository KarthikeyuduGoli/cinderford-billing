import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
const { app, db } = createApp({ dbFile: process.env.BILLING_DB });
const server = app.listen(port, '127.0.0.1', () => {
  console.log('Cinderford Billing is ready at http://127.0.0.1:' + port);
});
server.on('error', (error) => {
  console.error(error.message);
  db.close();
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () =>
    server.close(() => {
      db.close();
    })
  );
}
