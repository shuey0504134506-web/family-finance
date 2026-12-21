'use strict';
async function download(file, token, send = fetch) {
  const signal = AbortSignal.timeout(10000);
  const response = await send('https://www.call2all.co.il/ym/api/DownloadFile', {
    method: 'POST',
    body: new URLSearchParams({ token: token, path: 'ivr2:9/' + file + '.wav' }),
    signal,
    redirect: 'error',
  });
  if (!response.ok) throw Error('download');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1200000) throw Error('size');
    chunks.push(chunk);
  }
  const wav = Buffer.concat(chunks);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE')
    throw Error('wav');

  return wav.toString('base64');
}

module.exports = { download };
