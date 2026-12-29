/**
 * Client-side Microsoft Graph OneDrive API wrapper.
 *
 * Supports profile lookup, folder creation/browsing, downloading files,
 * simple PUT uploads (<= 4 MB), and chunked createUploadSession uploads (> 4 MB).
 */

import type { OneDriveAccount } from "./onedrive-auth";

export const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

/** Files <= 4 MB use simple PUT; larger files use Microsoft Graph upload sessions. */
export const SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024;

/** Chunk size must be a multiple of 320 KiB per Microsoft Graph spec (10 * 320 KiB = 3.2 MB). */
export const UPLOAD_CHUNK_SIZE = 327_680 * 10;

const SUPPORTED_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".webp"];

export interface OneDriveItem {
  id: string;
  name: string;
  size: number;
  eTag?: string;
  lastModifiedDateTime?: string;
  isFolder: boolean;
  mimeType?: string;
  parentPath?: string;
}

export class OneDriveGraphError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "OneDriveGraphError";
  }
}

export function isSupportedSketchnoteName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function encodeGraphPath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function authHeaders(accessToken: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

interface RawGraphItem {
  id?: string;
  name?: string;
  size?: number;
  eTag?: string;
  lastModifiedDateTime?: string;
  folder?: unknown;
  file?: { mimeType?: string };
  parentReference?: { path?: string };
}

function mapGraphItem(raw: RawGraphItem): OneDriveItem | null {
  if (!raw.id || !raw.name) return null;
  return {
    id: raw.id,
    name: raw.name,
    size: typeof raw.size === "number" ? raw.size : 0,
    eTag: typeof raw.eTag === "string" ? raw.eTag : undefined,
    lastModifiedDateTime:
      typeof raw.lastModifiedDateTime === "string" ? raw.lastModifiedDateTime : undefined,
    isFolder: Boolean(raw.folder),
    mimeType: raw.file?.mimeType,
    parentPath: raw.parentReference?.path,
  };
}

async function readGraphError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string; code?: string } };
    if (json.error?.message) return json.error.message;
    if (json.error?.code) return json.error.code;
  } catch {
    // Ignore non-JSON bodies.
  }
  return `HTTP ${res.status}`;
}

/** Fetch the signed-in Microsoft account display name and email. */
export async function getProfile(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveAccount> {
  const res = await fetchFn(
    `${GRAPH_BASE}/me?$select=displayName,mail,userPrincipalName`,
    { headers: authHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new OneDriveGraphError(`Could not load OneDrive profile: ${await readGraphError(res)}`, res.status);
  }
  const data = (await res.json()) as {
    displayName?: string;
    mail?: string | null;
    userPrincipalName?: string | null;
  };
  return {
    displayName: (data.displayName || "").trim() || "Microsoft Account",
    email: (data.mail || data.userPrincipalName || "").trim(),
  };
}

/** Look up an item by path relative to OneDrive root. Returns null on 404. */
export async function getItemByPath(
  accessToken: string,
  path: string,
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveItem | null> {
  const encoded = encodeGraphPath(path);
  if (!encoded) return null;
  const res = await fetchFn(`${GRAPH_BASE}/me/drive/root:/${encoded}:`, {
    headers: authHeaders(accessToken),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new OneDriveGraphError(`Could not inspect OneDrive path: ${await readGraphError(res)}`, res.status);
  }
  return mapGraphItem((await res.json()) as RawGraphItem);
}

/** Ensure every folder segment in `folderPath` exists under OneDrive root. */
export async function ensureFolder(
  accessToken: string,
  folderPath: string,
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveItem> {
  const segments = folderPath
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");
  if (segments.length === 0) {
    throw new OneDriveGraphError("Folder path cannot be empty.", 400);
  }

  const existingFull = await getItemByPath(accessToken, segments.join("/"), fetchFn);
  if (existingFull && existingFull.isFolder) return existingFull;

  let parentId: string | null = null;
  let currentItem: OneDriveItem | null = null;
  const built: string[] = [];

  for (const segment of segments) {
    built.push(segment);
    const check = await getItemByPath(accessToken, built.join("/"), fetchFn);
    if (check && check.isFolder) {
      currentItem = check;
      parentId = check.id;
      continue;
    }

    const createUrl = parentId
      ? `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(parentId)}/children`
      : `${GRAPH_BASE}/me/drive/root/children`;

    const res = await fetchFn(createUrl, {
      method: "POST",
      headers: authHeaders(accessToken, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        name: segment,
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail",
      }),
    });

    if (res.status === 409) {
      const refetched = await getItemByPath(accessToken, built.join("/"), fetchFn);
      if (refetched && refetched.isFolder) {
        currentItem = refetched;
        parentId = refetched.id;
        continue;
      }
    }

    if (!res.ok) {
      throw new OneDriveGraphError(
        `Could not create OneDrive folder "${segment}": ${await readGraphError(res)}`,
        res.status,
      );
    }

    const created = mapGraphItem((await res.json()) as RawGraphItem);
    if (!created) {
      throw new OneDriveGraphError(`Unexpected response creating folder "${segment}".`, 500);
    }
    currentItem = created;
    parentId = created.id;
  }

  if (!currentItem) {
    throw new OneDriveGraphError("Could not ensure OneDrive folder.", 500);
  }
  return currentItem;
}

async function listChildrenUrl(
  accessToken: string,
  initialUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveItem[]> {
  const items: OneDriveItem[] = [];
  let nextUrl: string | undefined = initialUrl;
  let pages = 0;

  while (nextUrl && pages < 20) {
    pages++;
    const res = await fetchFn(nextUrl, { headers: authHeaders(accessToken) });
    if (res.status === 404) return [];
    if (!res.ok) {
      throw new OneDriveGraphError(`Could not list OneDrive folder: ${await readGraphError(res)}`, res.status);
    }
    const data = (await res.json()) as {
      value?: RawGraphItem[];
      "@odata.nextLink"?: string;
    };
    for (const raw of data.value ?? []) {
      const mapped = mapGraphItem(raw);
      if (mapped) items.push(mapped);
    }
    nextUrl = typeof data["@odata.nextLink"] === "string" ? data["@odata.nextLink"] : undefined;
  }

  return items;
}

/** List children of OneDrive root ("root") or a specific folder item ID. */
export async function listFolderChildren(
  accessToken: string,
  folderId: string = "root",
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveItem[]> {
  const select = "$select=id,name,size,eTag,lastModifiedDateTime,folder,file,parentReference&$top=200";
  const url =
    folderId === "root"
      ? `${GRAPH_BASE}/me/drive/root/children?${select}`
      : `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(folderId)}/children?${select}`;
  return listChildrenUrl(accessToken, url, fetchFn);
}

/** List children of a folder specified by its path relative to OneDrive root. */
export async function listFolderChildrenByPath(
  accessToken: string,
  folderPath: string,
  fetchFn: typeof fetch = fetch,
): Promise<OneDriveItem[]> {
  const encoded = encodeGraphPath(folderPath);
  if (!encoded) return listFolderChildren(accessToken, "root", fetchFn);
  const select = "$select=id,name,size,eTag,lastModifiedDateTime,folder,file,parentReference&$top=200";
  const url = `${GRAPH_BASE}/me/drive/root:/${encoded}:/children?${select}`;
  return listChildrenUrl(accessToken, url, fetchFn);
}

/** Download raw file bytes by OneDrive item ID. */
export async function downloadItemBlob(
  accessToken: string,
  itemId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Blob> {
  const res = await fetchFn(
    `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(itemId)}/content`,
    { headers: authHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new OneDriveGraphError(`Could not download file from OneDrive: ${await readGraphError(res)}`, res.status);
  }
  return await blobFromDownloadResponse(res);
}

/** Download a file by path relative to OneDrive root. Returns null on 404. */
export async function downloadFileByPath(
  accessToken: string,
  filePath: string,
  fetchFn: typeof fetch = fetch,
): Promise<Blob | null> {
  const encoded = encodeGraphPath(filePath);
  if (!encoded) return null;
  const res = await fetchFn(`${GRAPH_BASE}/me/drive/root:/${encoded}:/content`, {
    headers: authHeaders(accessToken),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new OneDriveGraphError(`Could not download OneDrive file: ${await readGraphError(res)}`, res.status);
  }
  return await blobFromDownloadResponse(res);
}

/** Read download bytes ourselves so Safari does not hand back an empty or HTML Blob. */
async function blobFromDownloadResponse(res: Response): Promise<Blob> {
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new OneDriveGraphError("OneDrive returned an empty file.", res.status);
  }
  const head = new TextDecoder().decode(buffer.slice(0, 64)).trim().toLowerCase();
  if (head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("<head")) {
    throw new OneDriveGraphError(
      "OneDrive returned a web page instead of the file. Sign in again, then retry.",
      res.status,
    );
  }
  const type = res.headers.get("content-type") || "application/octet-stream";
  return new Blob([buffer], { type });
}

async function toBytes(data: Blob | Uint8Array | string): Promise<Uint8Array> {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Upload a file to OneDrive at `filePath`.
 * Uses simple PUT for files <= 4 MB and chunked createUploadSession for files > 4 MB.
 */
export async function uploadFileByPath(
  accessToken: string,
  filePath: string,
  data: Blob | Uint8Array | string,
  contentType: string = "application/octet-stream",
  fetchFn: typeof fetch = fetch,
  chunkSize: number = UPLOAD_CHUNK_SIZE,
): Promise<OneDriveItem> {
  const encoded = encodeGraphPath(filePath);
  if (!encoded) {
    throw new OneDriveGraphError("Upload path cannot be empty.", 400);
  }
  const bytes = await toBytes(data);

  if (bytes.byteLength <= SIMPLE_UPLOAD_LIMIT) {
    const res = await fetchFn(`${GRAPH_BASE}/me/drive/root:/${encoded}:/content`, {
      method: "PUT",
      headers: authHeaders(accessToken, { "Content-Type": contentType }),
      body: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: contentType,
      }),
    });
    if (!res.ok) {
      throw new OneDriveGraphError(`Could not upload file to OneDrive: ${await readGraphError(res)}`, res.status);
    }
    const item = mapGraphItem((await res.json()) as RawGraphItem);
    if (!item) throw new OneDriveGraphError("Unexpected OneDrive upload response.", 500);
    return item;
  }

  // Large file (> 4 MB): Microsoft Graph resumable upload session.
  const sessionRes = await fetchFn(`${GRAPH_BASE}/me/drive/root:/${encoded}:/createUploadSession`, {
    method: "POST",
    headers: authHeaders(accessToken, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      item: {
        "@microsoft.graph.conflictBehavior": "replace",
      },
    }),
  });
  if (!sessionRes.ok) {
    throw new OneDriveGraphError(
      `Could not start OneDrive upload session: ${await readGraphError(sessionRes)}`,
      sessionRes.status,
    );
  }
  const sessionJson = (await sessionRes.json()) as { uploadUrl?: string };
  if (!sessionJson.uploadUrl) {
    throw new OneDriveGraphError("OneDrive upload session did not return an uploadUrl.", 500);
  }

  const total = bytes.byteLength;
  const effectiveChunk = Math.max(327_680, chunkSize);
  let lastResponseItem: OneDriveItem | null = null;

  for (let start = 0; start < total; start += effectiveChunk) {
    const end = Math.min(start + effectiveChunk, total) - 1;
    const slice = bytes.subarray(start, end + 1);
    const chunkBlob = new Blob([
      slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) as ArrayBuffer,
    ]);
    const chunkRes = await fetchFn(sessionJson.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Type": "application/octet-stream",
      },
      body: chunkBlob,
    });
    if (!chunkRes.ok && chunkRes.status !== 202) {
      throw new OneDriveGraphError(
        `OneDrive chunk upload failed (${start}-${end}): ${await readGraphError(chunkRes)}`,
        chunkRes.status,
      );
    }
    if (chunkRes.status === 200 || chunkRes.status === 201) {
      lastResponseItem = mapGraphItem((await chunkRes.json()) as RawGraphItem);
    }
  }

  if (!lastResponseItem) {
    throw new OneDriveGraphError("OneDrive upload session finished without returning the uploaded item.", 500);
  }
  return lastResponseItem;
}

/** Delete a file by path relative to OneDrive root. Ignores 404. */
export async function deleteItemByPath(
  accessToken: string,
  filePath: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const encoded = encodeGraphPath(filePath);
  if (!encoded) return;
  const res = await fetchFn(`${GRAPH_BASE}/me/drive/root:/${encoded}:`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (res.status === 404 || res.ok) return;
  throw new OneDriveGraphError(`Could not delete OneDrive file: ${await readGraphError(res)}`, res.status);
}
