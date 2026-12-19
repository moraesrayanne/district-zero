// A page from another site cannot send a custom header without CORS, and the API does not allow
// CORS. The API refuses any request that is not a GET and lacks this header (E3-07); the web
// client adds it to all of them.
export const CSRF_HEADER = 'X-DZ-CSRF';
export const CSRF_HEADER_VALUE = '1';
