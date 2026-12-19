// Document-level Undo/Redo snapshot history (bounded ring buffer).

export function createHistory(limit = 50) {
  let past = [];
  let future = [];
  let lastKey = '';

  const clone = (doc) => structuredClone(doc);
  const keyOf = (doc) => JSON.stringify(doc);

  return {
    reset(snapshot) {
      past = [clone(snapshot)];
      future = [];
      lastKey = keyOf(snapshot);
    },
    push(snapshot) {
      const k = keyOf(snapshot);
      if (k === lastKey) return false;
      past.push(clone(snapshot));
      if (past.length > limit + 1) past.shift();
      future = [];
      lastKey = k;
      return true;
    },
    canUndo() {
      return past.length > 1;
    },
    canRedo() {
      return future.length > 0;
    },
    undo(current) {
      if (past.length <= 1) return null;
      const currentSnapshot = past.pop();
      future.push(currentSnapshot ?? clone(current));
      const target = clone(past[past.length - 1]);
      lastKey = keyOf(target);
      return target;
    },
    redo() {
      if (!future.length) return null;
      const next = future.pop();
      past.push(clone(next));
      lastKey = keyOf(next);
      return clone(next);
    },
  };
}
