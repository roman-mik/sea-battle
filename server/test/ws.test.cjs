const assert = require('node:assert/strict');
const { test } = require('node:test');
const WebSocket = require('ws');
const { createServerRuntime } = require('../dist/index.js');
const { buildRoomSnapshot } = require('../dist/rooms/snapshot.js');
const { generateLegalFleet } = require('../dist/ws/fleet.js');
const {
  parseClientCommand,
  validateFleet,
} = require('../dist/ws/protocol.js');

const validFleet = [
  { shipId: 'carrier', length: 5, x: 0, y: 0, orientation: 'horizontal' },
  { shipId: 'battleship', length: 4, x: 0, y: 2, orientation: 'horizontal' },
  { shipId: 'cruiser', length: 3, x: 0, y: 4, orientation: 'horizontal' },
  { shipId: 'submarine', length: 3, x: 0, y: 6, orientation: 'horizontal' },
  { shipId: 'destroyer', length: 2, x: 0, y: 8, orientation: 'horizontal' },
];

function waitForMessage(socket, type, timeoutMs = 3_000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`Timed out waiting for ${type}.`));
    }, timeoutMs);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === type) {
        clearTimeout(timeout);
        socket.off('message', onMessage);
        resolve(message);
      }
    };
    socket.on('message', onMessage);
  });
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { origin: 'http://localhost:5173' });
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

async function authenticate(url, roomId, playerCredential) {
  const socket = await openSocket(url);
  const authenticated = waitForMessage(socket, 'room.authenticated');
  const snapshot = waitForMessage(socket, 'room.snapshot');
  socket.send(JSON.stringify({
    type: 'room.authenticate',
    roomId,
    payload: { playerCredential },
  }));
  return { socket, authenticated: await authenticated, snapshot: await snapshot };
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json();
}

async function startRuntime(
  t,
  { clientBaseUrl = 'http://localhost:5173', nodeEnv } = {},
) {
  const previousAllowedOrigins = process.env.CLIENT_ALLOWED_ORIGINS;
  const previousClientBaseUrl = process.env.CLIENT_BASE_URL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.CLIENT_ALLOWED_ORIGINS = 'http://localhost:5173';
  if (clientBaseUrl === null) delete process.env.CLIENT_BASE_URL;
  else process.env.CLIENT_BASE_URL = clientBaseUrl;
  if (nodeEnv !== undefined) process.env.NODE_ENV = nodeEnv;
  const runtime = createServerRuntime();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    runtime.webSockets.close(runtime.server);
    await new Promise((resolve) => {
      if (!runtime.server.listening) return resolve();
      runtime.server.close(() => resolve());
      runtime.server.closeAllConnections();
    });
    if (previousAllowedOrigins === undefined) delete process.env.CLIENT_ALLOWED_ORIGINS;
    else process.env.CLIENT_ALLOWED_ORIGINS = previousAllowedOrigins;
    if (previousClientBaseUrl === undefined) delete process.env.CLIENT_BASE_URL;
    else process.env.CLIENT_BASE_URL = previousClientBaseUrl;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });
  await new Promise((resolve) => runtime.server.listen(0, '127.0.0.1', resolve));
  const { port } = runtime.server.address();
  return {
    runtime,
    sockets,
    apiUrl: `http://127.0.0.1:${port}/apiV1`,
    wsUrl: `ws://127.0.0.1:${port}/apiV1/ws`,
  };
}

test('defaults local invite links to the Vite client origin', async (t) => {
  const { apiUrl } = await startRuntime(t, {
    clientBaseUrl: null,
    nodeEnv: 'development',
  });
  const created = await postJson(`${apiUrl}/rooms`, {
    displayName: 'Captain',
    settings: { placementTimerSeconds: null, turnTimerSeconds: null },
  });

  const inviteUrl = new URL(created.inviteUrl);
  assert.equal(inviteUrl.origin, 'http://localhost:5173');
  assert.equal(inviteUrl.searchParams.get('roomId'), created.roomId);
});

test('requires CLIENT_BASE_URL in production', async (t) => {
  const { apiUrl } = await startRuntime(t, {
    clientBaseUrl: null,
    nodeEnv: 'production',
  });
  const response = await fetch(`${apiUrl}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      displayName: 'Captain',
      settings: { placementTimerSeconds: null, turnTimerSeconds: null },
    }),
  });

  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, 'SERVER_CONFIGURATION_ERROR');
});

test('parses commands and validates complete, non-overlapping fleets', () => {
  assert.equal(
    parseClientCommand({
      type: 'game.fire',
      roomId: 'room-1',
      requestId: 'fire-1',
      payload: { x: 4, y: 7 },
    }).type,
    'game.fire',
  );
  assert.equal(parseClientCommand({
    type: 'game.fire',
    roomId: 'room-1',
    requestId: 'fire-1',
    payload: { x: 10, y: 7 },
  }), undefined);
  assert.equal(validateFleet(validFleet).valid, true);

  const overlap = validFleet.map((ship) => ({ ...ship }));
  overlap[1].y = 0;
  assert.equal(validateFleet(overlap).valid, false);
  assert.equal(validateFleet(validFleet.slice(1)).valid, false);
  const extremeLength = validFleet.map((ship) => ({ ...ship }));
  extremeLength[0].length = 2 ** 31;
  assert.equal(validateFleet(extremeLength).valid, false);
});

test('generates only legal placements for missing fleet ships', () => {
  const partial = validFleet.slice(0, 2);
  const generated = generateLegalFleet(partial, () => 0.25);
  const result = validateFleet(generated);
  assert.equal(result.valid, true);
  assert.equal(generated.length, 5);
  assert.deepEqual(generated.slice(0, 2), partial);
});

test('player snapshot contains only that player’s fleet', () => {
  const ownPlayer = {
    playerId: 'p1',
    displayName: 'One',
    credentialHash: 'hash1',
    connected: true,
    fleetSubmitted: true,
    ownShips: validFleet,
    shotsAtOpponent: [],
    reconnectDeadlineAt: null,
  };
  const opponent = {
    playerId: 'p2',
    displayName: 'Two',
    credentialHash: 'hash2',
    connected: true,
    fleetSubmitted: true,
    ownShips: validFleet.map((ship) => ({ ...ship, x: ship.x + 5 })),
    shotsAtOpponent: [
      { x: 0, y: 0, result: 'hit' },
      { x: 9, y: 9, result: 'miss' },
    ],
    reconnectDeadlineAt: null,
  };
  const room = {
    roomId: 'room1',
    inviteCodeHash: 'invite',
    phase: 'battle',
    players: [ownPlayer, opponent],
    settings: { placementTimerSeconds: null, turnTimerSeconds: null },
    paused: false,
    activePlayerId: 'p1',
    placementDeadlineAt: null,
    placementRemainingMs: null,
    turnDeadlineAt: null,
    turnRemainingMs: null,
    seq: 10,
  };
  const snapshot = buildRoomSnapshot(room, ownPlayer);
  assert.deepEqual(snapshot.you.ownShips.map(({ shipId }) => shipId), [
    'carrier', 'battleship', 'cruiser', 'submarine', 'destroyer',
  ]);
  assert.deepEqual(snapshot.you.shotsAtOwnFleet, opponent.shotsAtOpponent);
  assert.deepEqual(snapshot.you.ownShips[0].hits, [{ x: 0, y: 0 }]);
  assert.deepEqual(snapshot.you.shotsAtOpponent, []);
  const serializedSnapshot = JSON.stringify(snapshot);
  assert.equal(
    serializedSnapshot.includes(JSON.stringify({ ...opponent.ownShips[0], hits: [] })),
    false,
  );
  assert.equal(Object.hasOwn(snapshot, 'opponentShips'), false);
  assert.equal(Object.hasOwn(snapshot.you, 'opponentShips'), false);
});

test('WebSocket endpoint authenticates, scopes snapshots, and deduplicates commands', async (t) => {
  const { apiUrl, wsUrl, sockets } = await startRuntime(t);

  const created = await postJson(`${apiUrl}/rooms`, {
    displayName: 'Captain',
    settings: { placementTimerSeconds: null, turnTimerSeconds: null },
  });
  assert.equal(new URL(created.inviteUrl).searchParams.get('roomId'), created.roomId);
  const inviteCode = new URL(created.inviteUrl).pathname.split('/').pop();
  const joined = await postJson(`${apiUrl}/rooms/${created.roomId}/join`, {
    inviteCode,
    displayName: 'Admiral',
  });

  const unauthenticated = await openSocket(wsUrl);
  sockets.push(unauthenticated);
  const unauthenticatedClose = new Promise((resolve) =>
    unauthenticated.once('close', (code) => resolve(code)),
  );
  unauthenticated.send(JSON.stringify({
    type: 'game.fire',
    requestId: 'before-auth',
    roomId: created.roomId,
    payload: { x: 0, y: 0 },
  }));
  assert.equal(await unauthenticatedClose, 1008);

  const invalidCredentialSocket = await openSocket(wsUrl);
  sockets.push(invalidCredentialSocket);
  const invalidCredential = waitForMessage(invalidCredentialSocket, 'command.rejected');
  invalidCredentialSocket.send(JSON.stringify({
    type: 'room.authenticate',
    roomId: created.roomId,
    payload: { playerCredential: 'invalid' },
  }));
  assert.equal((await invalidCredential).code, 'INVALID_CREDENTIAL');

  const creator = await authenticate(wsUrl, created.roomId, created.playerCredential);
  const opponent = await authenticate(wsUrl, created.roomId, joined.playerCredential);
  sockets.push(creator.socket, opponent.socket);
  assert.equal(creator.snapshot.roomId, created.roomId);
  assert.ok(creator.authenticated.seq < creator.snapshot.seq);
  assert.deepEqual(
    creator.snapshot.you.ownShips,
    [],
  );

  const creatorFleetAccepted = waitForMessage(creator.socket, 'room.fleet_accepted');
  const opponentFleetAccepted = waitForMessage(opponent.socket, 'room.fleet_accepted');
  const creatorFleetSnapshot = waitForMessage(creator.socket, 'room.snapshot');
  const opponentFleetSnapshot = waitForMessage(opponent.socket, 'room.snapshot');
  const creatorTurnChange = waitForMessage(creator.socket, 'game.turn_changed');
  const opponentTurnChange = waitForMessage(opponent.socket, 'game.turn_changed');
  creator.socket.send(JSON.stringify({
    type: 'room.submit_fleet',
    requestId: 'fleet-creator',
    roomId: created.roomId,
    payload: { ships: validFleet },
  }));
  opponent.socket.send(JSON.stringify({
    type: 'room.submit_fleet',
    requestId: 'fleet-opponent',
    roomId: created.roomId,
    payload: {
      ships: validFleet.map((ship) => ({ ...ship, x: ship.x + 5 })),
    },
  }));
  const [
    creatorFleetMessage,
    opponentFleetMessage,
    creatorFleetState,
    opponentFleetState,
  ] =
    await Promise.all([
      creatorFleetAccepted,
      opponentFleetAccepted,
      creatorFleetSnapshot,
      opponentFleetSnapshot,
    ]);
  assert.ok(creatorFleetMessage.seq < creatorFleetState.seq);
  assert.ok(opponentFleetMessage.seq < opponentFleetState.seq);
  assert.deepEqual(
    creatorFleetState.you.ownShips.map(({ shipId }) => shipId),
    validFleet.map(({ shipId }) => shipId),
  );
  assert.deepEqual(
    opponentFleetState.you.ownShips.map(({ shipId }) => shipId),
    validFleet.map(({ shipId }) => shipId),
  );

  const creatorSnapshot = await fetch(`${apiUrl}/rooms/${created.roomId}`, {
    headers: { Authorization: `Bearer ${created.playerCredential}` },
  }).then((response) => response.json());
  assert.equal(creatorSnapshot.phase, 'battle');
  const activePlayerId = creatorSnapshot.activePlayerId;
  const activeSocket = activePlayerId === created.playerId
    ? creator.socket
    : opponent.socket;
  const inactiveSocket = activeSocket === creator.socket
    ? opponent.socket
    : creator.socket;
  const wrongTurn = waitForMessage(inactiveSocket, 'command.rejected');
  inactiveSocket.send(JSON.stringify({
    type: 'game.fire',
    requestId: 'wrong-turn',
    roomId: created.roomId,
    payload: { x: 0, y: 0 },
  }));
  assert.equal((await wrongTurn).code, 'NOT_YOUR_TURN');

  await Promise.all([creatorTurnChange, opponentTurnChange]);
  const shooterId = activePlayerId;
  const targetCoordinate = activePlayerId === created.playerId
    ? { x: 5, y: 0 }
    : { x: 0, y: 0 };
  const resolvedShot = waitForMessage(activeSocket, 'game.shot_resolved');
  activeSocket.send(JSON.stringify({
    type: 'game.fire',
    requestId: 'fire-once',
    roomId: created.roomId,
    payload: targetCoordinate,
  }));
  assert.equal((await resolvedShot).result, 'hit');

  const duplicateResult = waitForMessage(activeSocket, 'game.shot_resolved');
  activeSocket.send(JSON.stringify({
    type: 'game.fire',
    requestId: 'fire-once',
    roomId: created.roomId,
    payload: { x: 9, y: 9 },
  }));
  assert.equal((await duplicateResult).shooterPlayerId, shooterId);

  const stateAfterRetry = await fetch(`${apiUrl}/rooms/${created.roomId}`, {
    headers: {
      Authorization: `Bearer ${
        activePlayerId === created.playerId
          ? created.playerCredential
          : joined.playerCredential
      }`,
    },
  }).then((response) => response.json());
  assert.equal(stateAfterRetry.you.shotsAtOpponent.length, 1);
  assert.equal(stateAfterRetry.activePlayerId, activePlayerId === created.playerId
    ? joined.playerId
    : created.playerId);
});

test('joining the second seat broadcasts public identity and placement phase', async (t) => {
  const { apiUrl, wsUrl, sockets } = await startRuntime(t);
  const created = await postJson(`${apiUrl}/rooms`, {
    displayName: 'Captain',
    settings: { placementTimerSeconds: null, turnTimerSeconds: null },
  });
  const creator = await authenticate(wsUrl, created.roomId, created.playerCredential);
  sockets.push(creator.socket);

  const joinedEventPromise = waitForMessage(creator.socket, 'room.player_joined');
  const phaseEventPromise = waitForMessage(creator.socket, 'room.phase_changed');
  const inviteCode = new URL(created.inviteUrl).pathname.split('/').pop();
  const joined = await postJson(`${apiUrl}/rooms/${created.roomId}/join`, {
    inviteCode,
    displayName: 'Admiral',
  });
  const [joinedEvent, phaseEvent] = await Promise.all([
    joinedEventPromise,
    phaseEventPromise,
  ]);
  assert.equal(joinedEvent.player.playerId, joined.playerId);
  assert.equal(Object.hasOwn(joinedEvent.player, 'playerCredential'), false);
  assert.equal(phaseEvent.phase, 'placement');
});

test('disconnect starts reconnect grace and reauthentication restores presence', async (t) => {
  const { apiUrl, wsUrl, sockets } = await startRuntime(t);
  const created = await postJson(`${apiUrl}/rooms`, {
    displayName: 'Captain',
    settings: { placementTimerSeconds: null, turnTimerSeconds: null },
  });
  const inviteCode = new URL(created.inviteUrl).pathname.split('/').pop();
  const joined = await postJson(`${apiUrl}/rooms/${created.roomId}/join`, {
    inviteCode,
    displayName: 'Admiral',
  });
  const creator = await authenticate(wsUrl, created.roomId, created.playerCredential);
  const opponent = await authenticate(wsUrl, created.roomId, joined.playerCredential);
  sockets.push(creator.socket, opponent.socket);

  const disconnected = waitForMessage(creator.socket, 'room.player_disconnected');
  const disconnectedSnapshot = waitForMessage(creator.socket, 'room.snapshot');
  opponent.socket.terminate();
  const disconnectEvent = await disconnected;
  assert.equal(disconnectEvent.player.playerId, joined.playerId);
  assert.ok(Date.parse(disconnectEvent.reconnectDeadlineAt) > Date.now());
  const offlineSnapshot = await disconnectedSnapshot;
  assert.equal(
    offlineSnapshot.players.find((player) => player.playerId === joined.playerId).connected,
    false,
  );

  const reconnectedNotice = waitForMessage(creator.socket, 'room.player_reconnected');
  const reconnectedSnapshot = waitForMessage(creator.socket, 'room.snapshot');
  const reconnected = await authenticate(
    wsUrl,
    created.roomId,
    joined.playerCredential,
  );
  sockets.push(reconnected.socket);
  assert.equal((await reconnectedNotice).playerId, joined.playerId);
  assert.equal(reconnected.snapshot.reconnectDeadlineAt, null);
  const onlineSnapshot = await reconnectedSnapshot;
  assert.equal(
    onlineSnapshot.players.find((player) => player.playerId === joined.playerId).connected,
    true,
  );
});

test('placement and turn deadlines perform automatic legal transitions', async (t) => {
  const { apiUrl, wsUrl, sockets } = await startRuntime(t);
  const created = await postJson(`${apiUrl}/rooms`, {
    displayName: 'Captain',
    settings: { placementTimerSeconds: 1, turnTimerSeconds: 1 },
  });
  const inviteCode = new URL(created.inviteUrl).pathname.split('/').pop();
  const joined = await postJson(`${apiUrl}/rooms/${created.roomId}/join`, {
    inviteCode,
    displayName: 'Admiral',
  });
  const creator = await authenticate(wsUrl, created.roomId, created.playerCredential);
  const opponent = await authenticate(wsUrl, created.roomId, joined.playerCredential);
  sockets.push(creator.socket, opponent.socket);

  const creatorAutoShot = waitForMessage(creator.socket, 'game.shot_resolved', 5_000);
  const opponentAutoShot = waitForMessage(opponent.socket, 'game.shot_resolved', 5_000);
  const creatorTurnChange = waitForMessage(creator.socket, 'game.turn_changed', 5_000);
  const opponentTurnChange = waitForMessage(opponent.socket, 'game.turn_changed', 5_000);

  const autoShot = await creatorAutoShot;
  const opponentView = await opponentAutoShot;
  assert.deepEqual(opponentView, autoShot);
  assert.equal(autoShot.result === 'hit' || autoShot.result === 'miss', true);
  await Promise.all([creatorTurnChange, opponentTurnChange]);

  const creatorState = await fetch(`${apiUrl}/rooms/${created.roomId}`, {
    headers: { Authorization: `Bearer ${created.playerCredential}` },
  }).then((response) => response.json());
  const opponentState = await fetch(`${apiUrl}/rooms/${created.roomId}`, {
    headers: { Authorization: `Bearer ${joined.playerCredential}` },
  }).then((response) => response.json());
  assert.equal(creatorState.phase, 'battle');
  assert.equal(creatorState.players.every((player) => player.fleetSubmitted), true);
  assert.equal(creatorState.you.ownShips.length, 5);
  assert.equal(validateFleet(creatorState.you.ownShips).valid, true);
  assert.equal(validateFleet(opponentState.you.ownShips).valid, true);
  const shooterState = autoShot.shooterPlayerId === created.playerId
    ? creatorState
    : opponentState;
  assert.equal(shooterState.you.shotsAtOpponent.length, 1);
});

test('WebSocket upgrade rejects an unlisted Origin', async (t) => {
  const { runtime, wsUrl } = await startRuntime(t);

  const statusCode = await new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl, {
      origin: 'https://untrusted.example',
    });
    socket.on('unexpected-response', (_request, response) => resolve(response.statusCode));
    socket.on('error', reject);
  });
  assert.equal(statusCode, 403);
});
