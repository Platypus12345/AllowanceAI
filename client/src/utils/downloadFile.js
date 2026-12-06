// Download a file from an authenticated API route.
//
// A plain <a href="/api/export/transactions.csv" download> cannot work here: the JWT
// lives in localStorage and goes out as an Authorization header, which a browser
// navigation does not send. So the response is fetched with the normal axios instance
// (interceptor and all), turned into a blob and handed to a synthetic link.
//
// `responseType: 'blob'` matters for a reason that is not obvious: without it axios
// parses the body as text and, for anything it believes is JSON, as an object — which
// corrupts a binary file and, for CSV, strips the UTF-8 BOM that makes Excel on
// Windows read the rupee sign correctly.

import api from '../api/axios';

export async function downloadFromApi(path, filename) {
  const res = await api.get(path, { responseType: 'blob' });

  // An error response is also a blob, so a failed download would otherwise "succeed"
  // and save a file containing {"error":"..."}.
  if (res.data?.type && res.data.type.includes('application/json')) {
    const text = await res.data.text();
    let message = 'That export could not be built.';
    try {
      message = JSON.parse(text).error || message;
    } catch {
      /* not JSON after all; keep the default */
    }
    throw new Error(message);
  }

  const url = URL.createObjectURL(res.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers; a tick is enough.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default downloadFromApi;
