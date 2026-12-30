import { randomUUID } from 'node:crypto';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

const MiB = 1024 * 1024;
const imageEndpoint = 'https://api.openai.com/v1/images/generations';
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');
const webmSignature = Buffer.from('1a45dfa3', 'hex');

async function checkFolder(folder) {
  if (typeof folder !== 'string' || !isAbsolute(folder) || !(await lstat(folder).catch(() => null))?.isDirectory()) {
    throw Error('The output folder is unavailable.');
  }
}

// Bound both transfer size and memory consumption. Keep partial downloads
// out of the artifact list, and never trust a provider-supplied filename.
async function saveAsset(folder, kind, extension, body, limit, signal) {
  await checkFolder(folder);
  const name = kind + '-' + randomUUID().slice(0, 8) + '.' + extension;
  const partial = join(folder, '.' + name + '.part');
  const file = await open(partial, 'wx', 0o600);
  try {
    let length = 0, prefix = Buffer.alloc(0);
    for await (const chunk of body) {
      signal?.throwIfAborted();
      length += chunk.byteLength;
      if (length > limit) throw Error('The ' + kind + ' exceeded ' + limit / MiB + ' MiB.');
      if (prefix.length < 4096) prefix = Buffer.concat([prefix, chunk.subarray(0, 4096 - prefix.length)]);
      await file.writeFile(chunk);
    }
    if (extension === 'mp4' && (prefix.length < 16 || prefix.toString('latin1', 4, 8) !== 'ftyp')) {
      throw Error('The video connector did not return an MP4 header.');
    }
    if (extension === 'webm' && (!prefix.subarray(0, 4).equals(webmSignature) || !prefix.includes('webm'))) {
      throw Error('The video connector did not return a WebM header.');
    }
    await file.close();
    signal?.throwIfAborted();
    await rename(partial, join(folder, name));
    return name;
  } catch (error) {
    await file.close().catch(() => {});
    await unlink(partial).catch(() => {});
    throw error;
  }
}

function imageError(status) {
  let message = 'Check the image prompt, model and account permissions.';
  if (status === 401) message = 'Check your OpenAI API key.';
  if (status === 403 || status === 404) message = 'Check whether this OpenAI project has access to the selected image model.';
  if (status === 429) message = 'Check your API credit, rate and usage limits.';
  if (status >= 500) message = 'OpenAI is temporarily unavailable. Check usage before retrying.';
  return Error('OpenAI Images API (' + status + '). ' + message);
}

async function imageBody(response, signal) {
  // GPT Image returns one base64-encoded PNG. Reject unexpected URL-only
  // responses, error bodies and other data without following external URLs.
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    length += chunk.byteLength;
    if (length > 64 * MiB) throw Error('Oversized image response.');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const b64 = data?.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || b64.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(b64)) throw Error('Missing image data.');
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(pngSignature) ||
      bytes.toString('latin1', 12, 16) !== 'IHDR' || !bytes.subarray(-12).equals(pngEnd)) throw Error('Invalid PNG.');
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const usage = {
    input: count(data.usage?.input_tokens), output: count(data.usage?.output_tokens),
    cached: count(data.usage?.input_tokens_details?.cached_tokens), searches: 0
  };
  return { bytes, usage };
}

export async function runImage({ key, model, prompt, folder, signal, onEvent = () => {} }) {
  const secret = typeof key === 'string' ? key.trim() : '';
  if (!secret || /[^\x21-\x7e]/.test(secret)) throw Error('Provide a valid OpenAI API key for image generation.');
  if (typeof model !== 'string' || !/^gpt-image-[a-zA-Z0-9._-]+$/.test(model)) throw Error('Choose a GPT Image model.');
  if (typeof prompt !== 'string' || !prompt.trim()) throw Error('Describe the image to generate.');
  if ([...prompt].length > 32000) throw Error('The image prompt exceeds 32,000 characters. Shorten the instructions or upstream inputs.');
  signal?.throwIfAborted();
  await checkFolder(folder);
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(300000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  onEvent('Generating one image with OpenAI');
  let response, image;
  try {
    response = await fetch(imageEndpoint, {
      method: 'POST', redirect: 'error', signal: combined,
      headers: { Authorization: 'Bearer ' + secret, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, n: 1, output_format: 'png' })
    });
    if (response.ok) image = await imageBody(response, combined);
    else await response.body?.cancel();
  } catch {
    signal?.throwIfAborted();
    if (timeout.aborted) throw Error('OpenAI image generation timed out. Check usage before retrying.');
    if (response && !response.ok) throw imageError(response.status);
    throw Error('Could not read a valid PNG from the OpenAI Images API. Check the connection and API usage before retrying.');
  }
  signal?.throwIfAborted();
  if (!response.ok) throw imageError(response.status);
  onEvent('Saving the generated image');
  const name = await saveAsset(folder, 'image', 'png', [image.bytes], 48 * MiB, signal);
  return { text: 'Saved ' + name + ' in Files & links.', usage: image.usage };
}

export async function saveVideo(response, folder, signal) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const extension = type === 'video/mp4' ? 'mp4' : type === 'video/webm' ? 'webm' : '';
  if (!extension) {
    if (!type || type.startsWith('text/') || type === 'application/json' || type.endsWith('+json')) return null;
    await response.body?.cancel();
    throw Error('The video connector must return video/mp4, video/webm, JSON or text with a link.');
  }
  if (!response.body) throw Error('The video connector returned an empty response.');
  if (Number(response.headers.get('content-length')) > 256 * MiB) {
    await response.body.cancel();
    throw Error('The video exceeded 256 MiB.');
  }
  const name = await saveAsset(folder, 'video', extension, response.body, 256 * MiB, signal);
  return 'Saved ' + name + ' in Files & links.';
}
