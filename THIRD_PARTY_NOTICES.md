# Third-party notices

Mentifaber's own work is covered by `LICENSE`. The components below belong to others and are used under their own
licences or terms, which still apply. The public credits are at mentifaber.org/credits.

## Libraries (loaded from public CDNs unless noted)

| Component | Version | Licence | Used in |
|---|---|---|---|
| Leaflet | 1.9.4 | BSD-2-Clause | maps (Unlit, Per Capita, Overhead), served from assets/maps/leaflet with its licence |
| world-atlas | 2.0.2 | ISC (data: Natural Earth, public domain) | the site's own world map, assets/maps/world-*.json (built by tools/maps/build-world.mjs) |
| topojson-client | 3.1.0 | ISC | used only to build that map; not shipped |
| @mlc-ai/web-llm | 0.2.86 | Apache-2.0 | AutoFaber Offline (/local-ai), loaded from jsDelivr; it downloads one of Llama 3.2 1B (Llama 3.2 Community License), Qwen 2.5 1.5B or Qwen 3 0.6B (Apache-2.0) |
| three.js | 0.169.0 | MIT | 3D scenes (Atlas, globe views) |
| GSAP (GreenSock) | 3.12.5 | GreenSock Standard "No Charge" License | scroll animation (Atlas Classic) |
| PDF.js | 3.11.174 | Apache-2.0 | DocCrawler |
| Mammoth | 1.6.0 | BSD-2-Clause | DocCrawler (.docx) |
| Tesseract.js | 5.0.4 | Apache-2.0 | text recognition (Worm Eater) |
| Pyodide | 0.26.4 | MPL-2.0 | Python in AutoFaber's runner |
| satellite.js | 5.0.0 | MIT (bundled: `assets/orbit/satellite.min.js`, notice kept in the file) | Overhead |
| Font Awesome Free | 6.5.0 | icons CC BY 4.0, fonts SIL OFL 1.1, code MIT | icons |
| llama.cpp | — | MIT | MENTIFABER AGENT container |

## Fonts

- Self-hosted: Literata, Schibsted Grotesk, Martian Mono, Azeret Mono: SIL Open Font License 1.1.
- From Google Fonts: Bricolage Grotesque, Bungee, Cinzel, Cormorant Garamond, DM Mono, EB Garamond, IBM Plex Mono,
  JetBrains Mono, Newsreader, Nunito, Orbitron, Playfair Display, Plus Jakarta Sans, Rajdhani, Share Tech Mono,
  Space Grotesk, Syncopate, Unbounded: SIL Open Font License 1.1 or Apache-2.0, as published by Google Fonts.
- Mentifaber Display and Hive Strata are original typefaces drawn by our own scripts (covered by `LICENSE`).

## Maps

- Map data © OpenStreetMap contributors (ODbL 1.0), close-in detail only; satellite imagery © Esri (World Imagery);
  land, borders and country names from Natural Earth (public domain), drawn by the site itself; radar from RainViewer.

## Data

| Source | Terms | Notes |
|---|---|---|
| NOAA SWPC, NWS (api.weather.gov), USGS earthquakes and volcanoes, NASA | U.S. government work, public domain | credited as sources |
| Open-Meteo (weather, geocoding) | data CC BY 4.0; free API for non-commercial use | attribution required; commercial use needs their paid plan |
| GDELT Project | free to use with citation | Vigil, AutoFaber's world record |
| CelesTrak | free, with attribution | Overhead |
| The Space Devs (Launch Library 2) | free tier, with attribution | launches |
| Where the ISS at? | free API | ISS position |
| GDACS (European Commission JRC) | with attribution | disaster alerts |
| adsb.lol | ODbL 1.0 | aircraft positions |
| adsb.fi | open data, terms on adsb.fi | aircraft positions |
| OpenSky Network | non-commercial research and personal use; commercial use needs their licence | aircraft positions |
| Planespotters.net | photos © their photographers, shown with credit and link | aircraft photos |
| CoinGecko | free API with attribution ("Data provided by CoinGecko") | prices |
| Coinbase, Yahoo Finance | their terms of service | prices |
| Frankfurter | open (European Central Bank rates) | currency |
| Open Food Facts, Open Beauty Facts | database ODbL 1.0, images CC BY-SA | Worm Eater |
| Wikipedia | text CC BY-SA 4.0 | excerpts, with links |
| arXiv | metadata CC0; papers under their own licences | AutoFaber knowledge |
| OpenAlex | CC0 | AutoFaber knowledge |
| Hugging Face Hub | each dataset and model under its own licence, shown on its page | AutoFaber knowledge |

## AI models and services

- Cloudflare Workers AI, used under Cloudflare's terms, plus each model's own licence:
  - Llama 3.1, 3.2, 3.3 and 4 (Meta): Llama Community License and Acceptable Use Policy. **Built with Llama.**
  - Gemma and SEA-LION (Gemma-based): Gemma Terms of Use and Prohibited Use Policy.
  - Qwen (Qwen3, Qwen2.5 Coder, QwQ): Apache-2.0 / Qwen licence. Mistral 7B and Small 3.1: Apache-2.0.
  - GPT-OSS 20B and 120B: Apache-2.0. DeepSeek R1 Distill Qwen 32B: MIT. Granite 4.0: Apache-2.0.
  - FLUX.1 [schnell]: Apache-2.0. Whisper: MIT. MeloTTS: MIT. BGE: MIT. LLaVA 1.5: Llama 2 Community License.
    Hermes 2 Pro: Apache-2.0. Deepgram Aura and Flux: Deepgram, via Cloudflare.
- MENTIFABER AGENT runs Qwen3 8B / 14B (Apache-2.0) in llama.cpp.
- Optional providers the owner adds keys for (OpenAI, Anthropic, Google Gemini, Groq, Mistral, OpenRouter,
  Hugging Face, ElevenLabs, Tavily, Brave, Serper, Exa and others) are used under each provider's own terms and
  usage policies.

## Textures and sound

- Lacuna's stone: "Rock Face 03" from [Poly Haven](https://polyhaven.com/a/rock_face_03), photography by Dario Barresi, processing by Rico Cilliers. CC0 (public domain); credited by choice.
- Lacuna's paper, folder stock and metal: Paper002, Paper003, Paper006 and Metal038 from [ambientCG](https://ambientcg.com) by Lennart Demes. CC0 (public domain); credited by choice.

If you believe something here is missing or wrongly credited, write to anders@mentifaber.org.
