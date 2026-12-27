/**
 * @template Step
 * @typedef {object} History
 * @property {(step: Step) => void} record Adds a step and discards redo.
 * @property {() => Step | undefined} undo Moves the latest step to the redo
 *   stack and returns it.
 * @property {() => Step | undefined} redo Moves the latest undone step back to
 *   the undo stack and returns it.
 * @property {() => void} clear
 */

/**
 * Bounded undo and redo stacks. A step is opaque here; the store decides what
 * it contains and how to apply it.
 *
 * @template Step
 * @param {number} limit Oldest steps are dropped beyond this; 0 disables undo.
 * @returns {History<Step>}
 */
export function createHistory(limit) {
  /** @type {Step[]} */
  let undoSteps = [];
  /** @type {Step[]} */
  let redoSteps = [];

  return {
    record(step) {
      redoSteps = [];
      undoSteps.push(step);
      if (undoSteps.length > limit) undoSteps.shift();
    },

    undo() {
      const step = undoSteps.pop();
      if (step) redoSteps.push(step);
      return step;
    },

    redo() {
      const step = redoSteps.pop();
      if (step) undoSteps.push(step);
      return step;
    },

    clear() {
      undoSteps = [];
      redoSteps = [];
    },
  };
}
