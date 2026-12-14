export type Toast = { id: number; message: string; tone: "info" | "error" };

class ToastStore {
  list = $state<Toast[]>([]);
  #id = 0;

  show(message: string, tone: Toast["tone"] = "info", ms = 4000) {
    const id = ++this.#id;
    this.list = [...this.list.slice(-2), { id, message, tone }];
    setTimeout(() => this.dismiss(id), ms);
  }

  dismiss(id: number) {
    this.list = this.list.filter((t) => t.id !== id);
  }
}

export const toasts = new ToastStore();
