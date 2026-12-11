import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { friendlyMessage } from './notify';

const SERVER = 'The server had a problem. Try again in a moment.';
const NETWORK = "Can't reach the server. Check your connection and try again.";

describe('friendlyMessage', () => {
  it('turns bare status codes and generic server text into a sentence', () => {
    expect(friendlyMessage(new ApiError(500, null), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(502, null, 'Bad Gateway'), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(500, null, 'Internal Server Error'), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(404, null, 'not found'), 'x')).toBe('It may have been deleted.');
    expect(friendlyMessage(new ApiError(403, null, 'Forbidden'), 'x')).toBe("You don't have access to this.");
  });

  it('keeps a human message from the server', () => {
    expect(friendlyMessage(new ApiError(400, null, 'Name is required'), 'x')).toBe('Name is required');
    expect(friendlyMessage(new ApiError(503, null, 'Bid storage is not set up yet'), 'x')).toBe('Bid storage is not set up yet');
    expect(friendlyMessage(new ApiError(408, null, 'Request timed out after 30s'), 'x')).toBe('Request timed out after 30s');
  });

  it('recognises a network failure but not other type errors', () => {
    expect(friendlyMessage(new TypeError('Failed to fetch'), 'x')).toBe(NETWORK);
    expect(friendlyMessage(new TypeError('NetworkError when attempting to fetch resource.'), 'x')).toBe(NETWORK);
    expect(friendlyMessage(new TypeError("Cannot read properties of undefined (reading 'id')"), 'Fallback')).toBe('Fallback');
  });

  it('falls back for empty input and uses plain strings and errors as they are', () => {
    expect(friendlyMessage(undefined, 'Fallback')).toBe('Fallback');
    expect(friendlyMessage('Saved twice', 'x')).toBe('Saved twice');
    expect(friendlyMessage('HTTP 500', 'Fallback')).toBe('Fallback');
    expect(friendlyMessage(new Error('Pick a profile first'), 'x')).toBe('Pick a profile first');
  });
});
