import type { SyncEventMessage } from '../src/types';

export type SyncEventListener = (event: SyncEventMessage) => void;

/**
 * In-memory per-user pub/sub bus for real-time SSE sync wakeups across devices.
 * Events contain only lightweight metadata (type, monotonic seq, sourceClientId)
 * and never carry plaintext or encrypted note payloads.
 */
export class SyncEventBus {
  private listeners = new Map<string, Set<SyncEventListener>>();

  subscribe(userId: string, listener: SyncEventListener): () => void {
    let set = this.listeners.get(userId);
    if (!set) {
      set = new Set<SyncEventListener>();
      this.listeners.set(userId, set);
    }
    set.add(listener);

    return () => {
      const current = this.listeners.get(userId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(userId);
      }
    };
  }

  publish(userId: string, event: SyncEventMessage): number {
    const set = this.listeners.get(userId);
    if (!set || set.size === 0) return 0;
    let delivered = 0;
    for (const listener of Array.from(set)) {
      try {
        listener(event);
        delivered += 1;
      } catch {
        // Isolate subscriber errors so other connected devices stay live
      }
    }
    return delivered;
  }

  getSubscriberCount(userId?: string): number {
    if (userId) {
      return this.listeners.get(userId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }
}
