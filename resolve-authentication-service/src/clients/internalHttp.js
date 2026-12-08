const axios = require('axios');
const { createServiceToken } = require('./serviceToken');

function createInternalHttpClient(baseURL) {
  const http = axios.create({ baseURL, timeout: 3000 });
  http.interceptors.request.use(async (request) => {
    request.headers.Authorization = `Bearer ${await createServiceToken()}`;
    return request;
  });
  return http;
}

module.exports = { createInternalHttpClient };
