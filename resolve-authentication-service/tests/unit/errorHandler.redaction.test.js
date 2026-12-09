const logger = require('../../src/utils/logger');
const { errorHandler } = require('../../src/middleware/errorHandler');

describe('errorHandler log redaction', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not log upstream request payloads or authorization headers', () => {
    const loggerSpy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const error = new Error('read ECONNRESET');
    error.name = 'AxiosError';
    error.code = 'ECONNRESET';
    error.config = {
      data: '{"plaintextPassword":"sensitive-password"}',
      headers: { Authorization: 'Bearer sensitive-token' },
    };
    error.request = { _header: 'Authorization: Bearer sensitive-token' };
    const request = { requestId: 'request-1', traceId: 'trace-1' };
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    errorHandler(error, request, response, jest.fn());

    const loggedFields = JSON.stringify(loggerSpy.mock.calls[0]);
    expect(loggedFields).not.toContain('sensitive-password');
    expect(loggedFields).not.toContain('sensitive-token');
    expect(loggedFields).toContain('ECONNRESET');
    expect(response.status).toHaveBeenCalledWith(500);
  });
});
