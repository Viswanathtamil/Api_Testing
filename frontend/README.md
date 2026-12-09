# API Test (React + Vite)

Swagger-style tool: upload an OpenAPI/Swagger JSON (.json or .txt), pick a module (tag),
then try GET / POST / PUT / PATCH / DELETE endpoints and view the live response.

## Run
    npm install
    npm run dev       # http://localhost:5173

## Notes
- The target API must allow CORS from http://localhost:5173, otherwise the browser blocks the call.
- Base URL is read from the file (servers / host+basePath) and can be edited in the top bar.
- Bearer token (optional) is sent as the Authorization header.

## Upload formats (any file extension)
1. Swagger / OpenAPI JSON
2. Postman collection JSON (folders become modules)
3. Notepad / text list, one API per line:  `GET https://example.com/api/users`
   (see sample-apis.txt; optional JSON body at end of line for POST/PUT)

## Check status of all
Upload page -> "Check status of all APIs". Only GET/HEAD/OPTIONS run by default;
POST/PUT/PATCH/DELETE must be ticked on purpose. Results can be downloaded as CSV.

## Flow
Login -> Dashboard (upload file, remove, select module, submit) -> Module page (Swagger-style) -> Check status.
A loading screen shows on every page change.

## Login
Set it in the `.env` file (restart `npm run dev` after editing):
- `VITE_LOGIN_API_URL` : check the login against your own backend (recommended), or
- `VITE_LOGIN_USER` / `VITE_LOGIN_PASSWORD` : one local login for internal use.
The login page does not display any credentials.

## Rules
- Base URL is required. It is taken from the file when present, otherwise enter it once (remembered per file).
- Auth token is optional. It is taken from the file when present, kept in memory only.
