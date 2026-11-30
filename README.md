# ext-core

Agar.io extension core protocol v23
from NuclearC Archive

## dev server
  
```
npm i
npm run dev
```

```
// ==UserScript==
// @name         develop extension
// @description  for Agar.io develop extension
// @version      1.0
// @match        *://agar.io/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/jquery/4.1.0/jquery.min.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

if (location.host === 'agar.io' && location.href !== 'https://agar.io/dev') {
  location.href = 'https://agar.io/dev';
  return;
}

const extloader = new class {
  constructor() {
    this.method = 'GET';
    this.URL = "http://localhost:5173/";
    this.HTML = ``;
    this.date = Date.now();
  }

  load() {
    this.setMessage();
    this.fetch();
  }

  setMessage() {
    document.body.innerHTML = "LOADING...";
  }

  fetch() {
    const request = new XMLHttpRequest();
    request.open(this.method, this.URL + "?date=" + this.date, true);
    request.onload = () => {
      this.HTML = request.responseText;
      this.write();
    };
    request.onerror = () => {
      document.body.innerHTML = "<div style='width: 100%; text-align: center; font-size: 24px; font-family: sans-serif;'>Failed to fetch files.</div>";
    }
    request.send();
  }
    replace(hello) {
        return hello;
    }

  write() {
    document.open();
    document.write(this.replace(this.HTML));
    document.close();
  }
}
extloader.load();
```