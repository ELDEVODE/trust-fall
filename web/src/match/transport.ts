import { LocalRoom } from '../sim';
import type { ClientMsg, Snapshot } from './protocol';

export interface TransportEvents {
  /** The latest state, and which seat is ours. */
  state(snapshot: Snapshot, me: number): void;
  inputs(seat: number, tick: number, data: string): void;
  /** Lost for good: the lobby is gone, full, or already playing. */
  closed(reason: string): void;
  /** Dropped or restored; the transport reconnects by itself. */
  online(connected: boolean): void;
}

export interface Transport {
  send(message: ClientMsg): void;
  close(): void;
}

/** A solo match: the server's own state machine, running in this tab. */
export function localTransport(
  name: string,
  rounds: number,
  events: TransportEvents,
): Transport {
  const room = new LocalRoom(name, rounds);
  const now = () => performance.now();
  let closed = false;
  const publish = () => {
    if (!closed) events.state(JSON.parse(room.snapshot(now())), 0);
  };
  const timer = window.setInterval(() => {
    if (room.tick(now())) publish();
  }, 50);
  queueMicrotask(publish);
  return {
    send(message) {
      if (closed) return;
      const refusal = room.handle(JSON.stringify(message), now());
      if (refusal) console.warn(`refused ${message.type}: ${refusal}`);
      // Live inputs change nothing that another part of this tab needs to hear about.
      if (message.type !== 'inputs') queueMicrotask(publish);
    },
    close() {
      closed = true;
      window.clearInterval(timer);
    },
  };
}

export function serverUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}/ws`;
}

type ServerMsg =
  | { type: 'welcome'; code: string; seat: number; token: string }
  | { type: 'state'; seat: number; state: Snapshot }
  | { type: 'inputs'; seat: number; tick: number; data: string }
  | { type: 'refused'; reason: string }
  | { type: 'closed'; reason: string };

const REASONS: Record<string, string> = {
  notFound: 'No lobby has that code.',
  full: 'That lobby is full.',
  busy: 'The game server is full. Try again in a minute.',
  alreadyStarted: 'That match has already started.',
};

const SEAT_KEY = 'seat';

interface SavedSeat {
  code: string;
  token: string;
}

/** The online seat this tab held before a reload, if any. */
export function savedSeat(): SavedSeat | null {
  try {
    return JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? 'null') as SavedSeat;
  } catch {
    return null;
  }
}

function saveSeat(seat: SavedSeat | null) {
  try {
    if (seat) sessionStorage.setItem(SEAT_KEY, JSON.stringify(seat));
    else sessionStorage.removeItem(SEAT_KEY);
  } catch {
    // Without storage a reload simply loses the seat.
  }
}

/** An online lobby. Pass an empty code to open a new one. */
export function serverTransport(
  name: string,
  code: string,
  events: TransportEvents,
): Transport {
  let socket: WebSocket;
  let closed = false;
  let attempts = 0;
  const saved = savedSeat();
  let seat = saved?.code === code ? saved : { code, token: '' };
  const queue: string[] = [];

  const connect = () => {
    const query = new URLSearchParams({ name, ...seat });
    socket = new WebSocket(`${serverUrl()}?${query}`);
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data as string) as ServerMsg;
      switch (message.type) {
        case 'welcome':
          attempts = 0;
          seat = { code: message.code, token: message.token };
          saveSeat(seat);
          for (const item of queue.splice(0)) socket.send(item);
          events.online(true);
          break;
        case 'state':
          events.state(message.state, message.seat);
          break;
        case 'inputs':
          events.inputs(message.seat, message.tick, message.data);
          break;
        case 'refused':
          console.warn(`refused: ${message.reason}`);
          break;
        case 'closed':
          closed = true;
          saveSeat(null);
          events.closed(REASONS[message.reason] ?? 'The lobby closed.');
          break;
      }
    };
    socket.onclose = () => {
      if (closed) return;
      attempts += 1;
      if (attempts > 8 || !seat.token) {
        closed = true;
        saveSeat(null);
        events.closed('Could not reach the game server.');
        return;
      }
      events.online(false);
      window.setTimeout(connect, Math.min(4000, 300 * 2 ** attempts));
    };
  };
  connect();
  return {
    send(message) {
      const text = JSON.stringify(message);
      if (socket.readyState === WebSocket.OPEN) socket.send(text);
      else queue.push(text);
    },
    close() {
      closed = true;
      saveSeat(null);
      socket.close();
    },
  };
}
