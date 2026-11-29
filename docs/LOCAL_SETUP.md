# Running RESTART on your own computer

You only do this once. It installs the tools RESTART needs, then checks that everything works.

## 1. Install Node.js
Node.js runs the build and test tools. Go to https://nodejs.org, download the version marked "LTS" and install it with the default options. Then open a terminal:
- Windows: press the Windows key, type "PowerShell" and open it.
- Mac: press Cmd+Space, type "Terminal" and open it.

Check it worked by typing `node -v` and pressing Enter. You should see a number that starts with v22 or higher (v20 is the minimum).

## 2. Open the project folder in the terminal
Unzip the project. In the terminal type `cd ` (with a space), drag the unzipped `restart-main` folder into the terminal window, and press Enter.

## 3. Install, then check
Run these one at a time. Each can take a minute.

```
npm install
npm run typecheck
npm test
npm run build
```

Each command should finish without the word "error". `npm test` ends with a line saying how many tests passed and `fail 0`.

## 4. See the app
```
npm run dev
```
Open http://localhost:5173 in your browser. Press Ctrl+C in the terminal to stop it.

## 5. Optional: browser tests
```
pip install playwright
playwright install chromium
npm run test:e2e
```

If any step shows an error, copy the whole message and send it to me.
