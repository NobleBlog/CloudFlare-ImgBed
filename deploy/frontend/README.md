# Building the customized frontend

Cloudflare-ImgBed ships the compiled Vue frontend in `frontend-dist`. Apply the [FTP patch](ftp-ui.patch) and the [interface patch](endfield-ui.patch) in order to revision `7953b53fed1e82a1e3c78bfc19db69f7a322f735` of [Sanyue-ImgHub](https://github.com/MarSeventh/Sanyue-ImgHub).

- **Appearance** uses cool gray surfaces, a yellow accent, pill-shaped controls, rounded panels, and a faint grid.
- **Upload workspace** places the file and URL tools beside a live queue, with the queue below the tools on phones.
- **Administration** uses a dark command bar, persistent navigation, and a file and settings layout shared across light and dark modes.

The color and layout draw on the [Endfield UI skill](https://github.com/hhikr/endfield-ui-skill) at revision `96702a3`. The Latin subset of Saira is served locally and its SIL Open Font License is included in `static/Saira-OFL.txt`.

```sh
git clone https://github.com/MarSeventh/Sanyue-ImgHub.git
cd Sanyue-ImgHub
git checkout --detach 7953b53fed1e82a1e3c78bfc19db69f7a322f735
git apply /path/to/CloudFlare-ImgBed/deploy/frontend/ftp-ui.patch
git apply /path/to/CloudFlare-ImgBed/deploy/frontend/endfield-ui.patch
npm ci
npm test
npm run build
```

Copy the generated `dist` files into `frontend-dist` and remove superseded hashed assets. `npm run build:pages` in Cloudflare-ImgBed builds the Pages Functions bundle separately.
