/**
 * Records hold JSON data only, so storage and transport adapters can round-trip
 * them without loss: null, booleans, strings, finite numbers, dense arrays and
 * plain objects. Everything else is rejected instead of being silently changed.
 *
 * Array items are `any` because the installed TypeScript 3.9 cannot describe a
 * recursive array in JSDoc. `copyPlainData` does check them.
 *
 * @typedef {null | boolean | number | string | readonly any[] | { readonly [key: string]: PlainValue }} PlainValue
 * @typedef {{ readonly [key: string]: PlainValue }} PlainObject
 */

/**
 * Validates `value` and returns a deeply frozen copy. Nothing is shared with
 * the input, and -0 becomes 0 because JSON cannot represent it.
 *
 * @param {unknown} value
 * @param {string} path Where the value sits, for error messages.
 * @param {Set<object>} [ancestors] Containers being copied, to detect cycles.
 * @returns {PlainValue}
 */
export function copyPlainData(value, path, ancestors = new Set()) {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw notPlain(path, String(value));
    return value + 0;
  }
  if (typeof value !== 'object') throw notPlain(path, typeof value);

  const container = /** @type {object} */ (value);
  if (ancestors.has(container)) throw notPlain(path, 'a circular reference');
  ancestors.add(container);
  const copy = Array.isArray(container)
    ? copyArray(container, path, ancestors)
    : copyObject(container, path, ancestors);
  ancestors.delete(container);
  return copy;
}

/**
 * Like `copyPlainData`, for places that need an object rather than any value.
 *
 * @param {unknown} value
 * @param {string} path
 * @returns {PlainObject}
 */
export function copyPlainObject(value, path) {
  const copy = copyPlainData(value, path);
  if (!isPlainObject(copy)) throw new TypeError(`${path} must be an object`);
  return copy;
}

/**
 * @param {PlainValue | undefined} value A value that is already plain data.
 * @returns {value is PlainObject}
 */
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Structural equality for plain data. Object key order is not significant.
 *
 * @param {PlainValue} a
 * @param {PlainValue} b
 * @returns {boolean}
 */
export function isEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length && a.every((item, index) => isEqual(item, b[index]))
    );
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => hasOwn(b, key) && isEqual(a[key], b[key]))
  );
}

/**
 * @param {object} target
 * @param {string} key
 */
export function hasOwn(target, key) {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * @param {unknown[]} source
 * @param {string} path
 * @param {Set<object>} ancestors
 */
function copyArray(source, path, ancestors) {
  if (Object.getPrototypeOf(source) !== Array.prototype) {
    throw notPlain(path, 'an array subclass');
  }
  // A dense array owns exactly its indexes plus `length`.
  if (Reflect.ownKeys(source).length !== source.length + 1) {
    throw notPlain(path, 'an array with holes or extra properties');
  }
  return Object.freeze(
    Array.from({ length: source.length }, (_, index) =>
      copyProperty(source, String(index), `${path}[${index}]`, ancestors),
    ),
  );
}

/**
 * @param {object} source
 * @param {string} path
 * @param {Set<object>} ancestors
 */
function copyObject(source, path, ancestors) {
  const prototype = Object.getPrototypeOf(source);
  if (prototype !== Object.prototype && prototype !== null) {
    throw notPlain(path, 'a class instance or built-in object');
  }
  const entries = Reflect.ownKeys(source).map((key) => {
    if (typeof key !== 'string') throw notPlain(path, 'a symbol key');
    return [key, copyProperty(source, key, `${path}.${key}`, ancestors)];
  });
  // fromEntries defines properties, so a "__proto__" key stays ordinary data.
  return Object.freeze(Object.fromEntries(entries));
}

/**
 * @param {object} source
 * @param {string} key
 * @param {string} path
 * @param {Set<object>} ancestors
 */
function copyProperty(source, key, path, ancestors) {
  const property = Object.getOwnPropertyDescriptor(source, key);
  if (!property) throw notPlain(path, 'an array hole');
  if (!('value' in property)) throw notPlain(path, 'a getter or setter');
  if (!property.enumerable) throw notPlain(path, 'a non-enumerable property');
  return copyPlainData(property.value, path, ancestors);
}

/**
 * @param {string} path
 * @param {string} found
 */
function notPlain(path, found) {
  return new TypeError(`${path} must be plain JSON data, but found ${found}`);
}
