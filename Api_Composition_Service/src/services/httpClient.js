const { ApiError } = require("../errors");

function createHttpClient({ timeoutMs }) {
    return {
        async getJson(url, { accessToken, headers = {}, timeout = timeoutMs } = {}) {
            return requestJson(url, {
                method: "GET",
                accessToken,
                headers,
                timeout
            });
        },

        async postJson(url, body, { accessToken, headers = {}, timeout = timeoutMs } = {}) {
            return requestJson(url, {
                method: "POST",
                body: JSON.stringify(body),
                accessToken,
                headers: { "content-type": "application/json", ...headers },
                timeout
            });
        }
    };
}

async function requestJson(url, { method, body, accessToken, headers, timeout }) {
    let response;
    try {
        const requestHeaders = { accept: "application/json", ...headers };
        if (accessToken) requestHeaders.authorization = `Bearer ${accessToken}`;
        response = await fetch(url, {
            method,
            body,
            headers: requestHeaders,
            signal: AbortSignal.timeout(timeout)
        });
    } catch (error) {
        throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "A downstream service is unavailable");
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new ApiError(502, "UPSTREAM_INVALID_RESPONSE", "A downstream service returned an invalid response");
    }
    if (!response.ok) {
        const error = new ApiError(
            response.status === 403 ? 403 : response.status >= 500 ? 503 : 502,
            response.status === 403 ? "UPSTREAM_FORBIDDEN" : "UPSTREAM_REQUEST_FAILED",
            "A downstream request could not be completed"
        );
        error.upstreamStatus = response.status;
        throw error;
    }
    return payload;
}

module.exports = { createHttpClient };
