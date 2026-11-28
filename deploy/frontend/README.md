# Building the FTP / FTPS frontend

Cloudflare-ImgBed ships the compiled Vue frontend in `frontend-dist`. The FTP changes are maintained as [a patch](ftp-ui.patch) against revision `7953b53fed1e82a1e3c78bfc19db69f7a322f735` of [Sanyue-ImgHub](https://github.com/MarSeventh/Sanyue-ImgHub).

```sh
git clone https://github.com/MarSeventh/Sanyue-ImgHub.git
cd Sanyue-ImgHub
git checkout --detach 7953b53fed1e82a1e3c78bfc19db69f7a322f735
git apply /path/to/CloudFlare-ImgBed/deploy/frontend/ftp-ui.patch
npm ci
npm test
npm run build
```

Copy the generated `dist` files into `frontend-dist` and remove superseded hashed assets. `npm run build:pages` in Cloudflare-ImgBed builds the Pages Functions bundle separately.
