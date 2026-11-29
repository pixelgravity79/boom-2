/* Test-only local MQTT-over-WebSocket broker, standing in for the free public brokers the game uses
 * outside claude.ai. Returns { url, close }.
 */
const http = require('http');
const { WebSocketServer, createWebSocketStream } = require('ws');

async function startBroker() {
  const { Aedes } = require('aedes');
  const broker = typeof Aedes.createBroker === 'function' ? await Aedes.createBroker() : new Aedes();
  const server = http.createServer();
  const wss = new WebSocketServer({ server, handleProtocols: (protocols) => (protocols.has('mqtt') ? 'mqtt' : false) });
  wss.on('connection', (socket) => broker.handle(createWebSocketStream(socket)));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'ws://127.0.0.1:' + server.address().port;
  return {
    url,
    close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(() => server.close(() => broker.close(() => r()))); }),
  };
}
module.exports = { startBroker };
