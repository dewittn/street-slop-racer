import settings from "../../config/online.json";
import joinPage from "../../src/join.html";
import { areaKey } from "../area";
import { HttpError } from "../http-error";
import { MAX_IDLE_SECONDS, worldRoutes } from "../world-routes";
import { checkedArea, type WorldSource } from "../world-source";
import { networkAddresses, tailscaleAddresses } from "./addresses";
import { Room, turnAway, type Member } from "./room";

export type SeatData = { isHost: boolean; key?: string; room?: Room; member?: Member };
type Serve = (options: Bun.Serve.Options<SeatData, string>) => Bun.Server<SeatData>;
type GameSocket = Bun.ServerWebSocket<SeatData>;

const KEY_BYTES = 6;
const EVERY_ADDRESS = "0.0.0.0";

export class RoomKeeper {
  readonly #world: WorldSource;
  readonly #port: number;
  readonly #serve: Serve;
  #room?: Room;
  #key?: string;
  #guests?: Bun.Server<SeatData>;

  constructor(world: WorldSource, port = settings.guestPort, serve: Serve = Bun.serve) {
    this.#world = world;
    this.#port = port;
    this.#serve = serve;
  }

  get isOpen(): boolean {
    return this.#room !== undefined;
  }

  readonly websocket: Bun.WebSocketHandler<SeatData> = {
    maxPayloadLength: settings.mostMessageBytes,
    open: (socket) => (socket.data.isHost ? this.#openRoom(socket) : this.#admit(socket)),
    message: (socket, words) => void this.#pass(socket, String(words)),
    close: (socket) => this.#dismiss(socket),
  };

  close(): void {
    this.#room?.close("host-left");
    this.#room = undefined;
    this.#key = undefined;
    void this.#guests?.stop(true);
    this.#guests = undefined;
  }

  #openRoom(socket: GameSocket): void {
    if (this.#room) return turnAway(socket, "taken");
    try {
      this.#guests = this.#serveGuests();
    } catch {
      return turnAway(socket, "port-busy");
    }
    this.#key = Buffer.from(crypto.getRandomValues(new Uint8Array(KEY_BYTES))).toString("base64url");
    const { port } = this.#guests;
    const link = (address: string) => `http://${address}:${port}`;
    this.#room = new Room(this.#world, { network: networkAddresses().map(link), tailscale: tailscaleAddresses().map(link), path: `/?room=${this.#key}` });
    this.#seat(socket, this.#room);
  }

  #admit(socket: GameSocket): void {
    if (this.#room && socket.data.key === this.#key) this.#seat(socket, this.#room);
    else turnAway(socket, "unknown-link");
  }

  #seat(socket: GameSocket, room: Room): void {
    socket.data.room = room;
    socket.data.member = room.join(socket, socket.data.isHost);
  }

  async #pass({ data: { room, member } }: GameSocket, words: string): Promise<void> {
    if (!room || !member) return;
    try {
      await room.hear(member, words);
    } catch (error) {
      process.stderr.write(`Ignored a message from ${member.profile.name}: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }

  #dismiss({ data: { room, member } }: GameSocket): void {
    if (!room || !member || room !== this.#room) return;
    if (member.isHost) this.close();
    else room.leave(member);
  }

  #serveGuests(): Bun.Server<SeatData> {
    return this.#serve({
      port: this.#port,
      hostname: EVERY_ADDRESS,
      idleTimeout: MAX_IDLE_SECONDS,
      development: process.env.NODE_ENV !== "production",
      routes: {
        "/": joinPage,
        ...worldRoutes(this.#world, (area) => {
          if (!this.#room?.area || areaKey(area) !== areaKey(checkedArea(this.#room.area))) throw new HttpError(403, "This link only opens the area of the race.");
        }),
        "/api/room": (request, server) => {
          const key = new URL(request.url).searchParams.get("room") ?? undefined;
          return server.upgrade(request, { data: { isHost: false, key } }) ? undefined : new Response(null, { status: 426 });
        },
      },
      websocket: this.websocket,
      fetch: () => Response.json({ error: "Not found." }, { status: 404 }),
    });
  }
}
