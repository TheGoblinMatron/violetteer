import { identityToken } from './identity.ts';

export const photoKey = /^(?:archive|user)-photos\/\d+\/[a-f0-9-]+-(?:main|thumb)\.webp$/;
export function validMediaKey(key: string) {
  return photoKey.test(key) || /^avatars\/[a-zA-Z0-9_-]+\.webp$/.test(key);
}

async function request(method: 'GET' | 'HEAD' | 'DELETE' | 'PUT', key: string, data?: Buffer) {
  const account = process.env.AZURE_STORAGE_ACCOUNT;
  if (!account || !/^[a-z0-9]{3,24}$/.test(account) || !validMediaKey(key))
    throw new Error('Invalid media target');
  const response = await fetch(`https://${account}.blob.core.windows.net/media/${key}`, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization:
        'Bearer ' +
        (await identityToken('https://storage.azure.com/', process.env.MANAGED_IDENTITY_CLIENT_ID)),
      'x-ms-version': '2023-11-03',
      'x-ms-date': new Date().toUTCString(),
      ...(data && {
        'x-ms-blob-type': 'BlockBlob',
        'Content-Type': 'image/webp',
        'x-ms-blob-cache-control': 'private, no-store',
      }),
    },
    body: data ? new Uint8Array(data) : undefined,
  });
  if (response.ok) return response;
  await response.body?.cancel();
  if (
    method !== 'PUT' &&
    response.status === 404 &&
    response.headers.get('x-ms-error-code') === 'BlobNotFound'
  )
    return null;
  throw new Error(`Blob ${method} failed (${response.status})`);
}

export const blobs = {
  async read(key: string) {
    const response = await request('GET', key);
    return response ? Buffer.from(await response.arrayBuffer()) : null;
  },
  async size(key: string) {
    const length = (await request('HEAD', key))?.headers.get('content-length');
    return length && Number.isSafeInteger(Number(length)) && Number(length) > 0 ? Number(length) : null;
  },
  async exists(key: string) {
    return Boolean(await request('HEAD', key));
  },
  async put(key: string, data: Buffer) {
    await request('PUT', key, data);
  },
  async remove(key: string) {
    await request('DELETE', key);
  },
};
