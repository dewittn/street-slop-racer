import { parseFromServer, type FromServer, type ToServer } from "./protocol";

type LinkHandlers = { onMessage: (message: FromServer) => void; onLost: () => void };

export class RoomLink {
  readonly #socket: WebSocket;
  #waiting: string[] = [];
  #isClosed = false;

  constructor(url: string, { onMessage, onLost }: LinkHandlers) {
    this.#socket = new WebSocket(url);
    this.#socket.addEventListener("open", () => {
      for (const words of this.#waiting) this.#socket.send(words);
      this.#waiting = [];
    });
    this.#socket.addEventListener("message", ({ data }) => {
      const message = parseFromServer(String(data));
      if (message && !this.#isClosed) onMessage(message);
    });
    this.#socket.addEventListener("close", () => {
      if (!this.#isClosed) onLost();
    });
  }

  send(message: ToServer): void {
    const words = JSON.stringify(message);
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(words);
    else if (this.#socket.readyState === WebSocket.CONNECTING) this.#waiting.push(words);
  }

  close(): void {
    this.#isClosed = true;
    this.#socket.close();
  }
}

export function roomUrl({ protocol, host, search }: Pick<Location, "protocol" | "host" | "search">): string {
  return `${protocol === "https:" ? "wss:" : "ws:"}//${host}/api/room${search}`;
}
