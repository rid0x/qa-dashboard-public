// Netlify Function: proxy.js
// Handles all API calls to Teamwork and Qase, bypassing CORS
exports.handler = async function(event) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Target-URL, X-Auth',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Content-Type': 'application/json'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  // Target URL comes from query param: /.netlify/functions/proxy?url=https://...
  const targetUrl = event.queryStringParameters && event.queryStringParameters.url;
  if (!targetUrl) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing url param' }) };
  }

  // Auth header forwarded from client
  const authHeader = event.headers['authorization'] || event.headers['Authorization'] || '';
  const tokenHeader = event.headers['token'] || event.headers['Token'] || '';

  try {
    const fetchHeaders = {};
    if (authHeader) fetchHeaders['Authorization'] = authHeader;
    if (tokenHeader) fetchHeaders['Token'] = tokenHeader;

    // Forward Content-Type from client (preserves multipart/form-data boundary)
    const incomingCT = event.headers['content-type'] || event.headers['Content-Type'];
    if (incomingCT) {
      fetchHeaders['Content-Type'] = incomingCT;
    } else if (event.httpMethod !== 'GET') {
      fetchHeaders['Content-Type'] = 'application/json';
    }

    const fetchOptions = {
      method: event.httpMethod,
      headers: fetchHeaders,
    };
    if (event.body && event.httpMethod !== 'GET') {
      // Netlify base64-encodes binary bodies (e.g. multipart file uploads)
      fetchOptions.body = event.isBase64Encoded
        ? Buffer.from(event.body, 'base64')
        : event.body;
    }

    const response = await fetch(targetUrl, fetchOptions);
    const body = await response.text();

    return {
      statusCode: response.status,
      headers,
      body
    };
  } catch (e) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: e.message })
    };
  }
};
