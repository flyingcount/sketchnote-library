/**
 * Polyfills for iPadOS / Safari 16. Some iPads cannot upgrade past 16.x.
 * pdf.js 6.x (including the legacy build) calls Promise.withResolvers, which
 * Safari added in 17.4. The worker also packs fonts with
 * ArrayBuffer.prototype.transferToFixedLength (Safari 17.4). The worker runs
 * in its own global scope, so this file is loaded both on the main thread and
 * as the first import of the pdf.js worker.
 */

function defineValue(target, name, value) {
  if (target == null) return;
  if (typeof target[name] === "function") return;
  try {
    Object.defineProperty(target, name, {
      configurable: true,
      writable: true,
      value,
    });
  } catch {
    try {
      target[name] = value;
    } catch {
      // Ignore read-only hosts.
    }
  }
}

function bytesToHex(bytes) {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex) {
  const clean = String(hex);
  if (clean.length % 2 !== 0) throw new SyntaxError("Invalid hex string");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    const byte = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) throw new SyntaxError("Invalid hex string");
    out[i] = byte;
  }
  return out;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(String(base64));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function* iterateReadableStream() {
  const reader = this.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be released after cancel.
    }
  }
}

/**
 * Install Safari 16 missing APIs used by pdf.js. Safe to call more than once.
 * @param {typeof globalThis} [root]
 */
export function installPdfPolyfills(root = globalThis) {
  const PromiseCtor = root.Promise;
  if (PromiseCtor && typeof PromiseCtor.withResolvers !== "function") {
    defineValue(PromiseCtor, "withResolvers", function withResolvers() {
      let resolve;
      let reject;
      const promise = new PromiseCtor((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    });
  }

  if (PromiseCtor && typeof PromiseCtor.try !== "function") {
    defineValue(PromiseCtor, "try", function promiseTry(callback, ...args) {
      return new PromiseCtor((resolve) => {
        resolve(callback(...args));
      });
    });
  }

  const ReadableStreamCtor = root.ReadableStream;
  if (ReadableStreamCtor?.prototype && typeof ReadableStreamCtor.prototype[Symbol.asyncIterator] !== "function") {
    defineValue(ReadableStreamCtor.prototype, Symbol.asyncIterator, iterateReadableStream);
    if (typeof ReadableStreamCtor.prototype.values !== "function") {
      defineValue(ReadableStreamCtor.prototype, "values", iterateReadableStream);
    }
  }

  const uint8Proto = root.Uint8Array?.prototype;
  if (uint8Proto && typeof uint8Proto.toHex !== "function") {
    defineValue(uint8Proto, "toHex", function toHex() {
      return bytesToHex(this);
    });
  }
  if (root.Uint8Array && typeof root.Uint8Array.fromHex !== "function") {
    defineValue(root.Uint8Array, "fromHex", function fromHex(hex) {
      return hexToBytes(hex);
    });
  }
  if (uint8Proto && typeof uint8Proto.toBase64 !== "function") {
    defineValue(uint8Proto, "toBase64", function toBase64() {
      return bytesToBase64(this);
    });
  }
  if (root.Uint8Array && typeof root.Uint8Array.fromBase64 !== "function") {
    defineValue(root.Uint8Array, "fromBase64", function fromBase64(base64) {
      return base64ToBytes(base64);
    });
  }

  if (root.URL && typeof root.URL.parse !== "function") {
    defineValue(root.URL, "parse", function parse(url, base) {
      try {
        return new root.URL(url, base);
      } catch {
        return null;
      }
    });
  }

  if (root.Map && typeof root.Map.groupBy !== "function") {
    defineValue(root.Map, "groupBy", function groupBy(items, callback) {
      const map = new root.Map();
      let index = 0;
      for (const item of items) {
        const key = callback(item, index);
        const group = map.get(key);
        if (group) group.push(item);
        else map.set(key, [item]);
        index += 1;
      }
      return map;
    });
  }

  const arrayProto = root.Array?.prototype;
  if (arrayProto && typeof arrayProto.findLast !== "function") {
    defineValue(arrayProto, "findLast", function findLast(predicate, thisArg) {
      for (let i = this.length - 1; i >= 0; i -= 1) {
        if (predicate.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    });
  }
  if (arrayProto && typeof arrayProto.toSorted !== "function") {
    defineValue(arrayProto, "toSorted", function toSorted(compareFn) {
      return this.slice().sort(compareFn);
    });
  }

  const arrayBufferProto = root.ArrayBuffer?.prototype;
  if (arrayBufferProto && typeof arrayBufferProto.transferToFixedLength !== "function") {
    defineValue(arrayBufferProto, "transferToFixedLength", function transferToFixedLength(newByteLength) {
      const nextLength = newByteLength === undefined ? this.byteLength : Number(newByteLength);
      if (!Number.isFinite(nextLength) || nextLength < 0) {
        throw new RangeError("Invalid array buffer length");
      }
      const copy = new root.ArrayBuffer(nextLength);
      const src = new Uint8Array(this);
      const dest = new Uint8Array(copy);
      dest.set(src.subarray(0, Math.min(src.length, dest.length)));
      return copy;
    });
  }
  if (arrayBufferProto && typeof arrayBufferProto.transfer !== "function") {
    defineValue(arrayBufferProto, "transfer", function transfer(newByteLength) {
      return this.transferToFixedLength(newByteLength);
    });
  }

  const abortSignalCtor = root.AbortSignal;
  if (abortSignalCtor && typeof abortSignalCtor.any !== "function") {
    defineValue(abortSignalCtor, "any", function any(signals) {
      const controller = new root.AbortController();
      const list = Array.from(signals || []);
      const abort = () => {
        try {
          controller.abort();
        } catch {
          // Already aborted.
        }
      };
      for (const signal of list) {
        if (!signal) continue;
        if (signal.aborted) {
          abort();
          break;
        }
        if (typeof signal.addEventListener === "function") {
          signal.addEventListener("abort", abort, { once: true });
        }
      }
      return controller.signal;
    });
  }
}

installPdfPolyfills();
