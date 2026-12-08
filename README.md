# Jarvis

A personal voice assistant for your Android phone. Tap the glowing orb, talk, and Jarvis answers out loud.

There are two parts:

1. **Jarvis (the web app).** Lives in this repo and runs from GitHub Pages. You install it from Chrome like an app. Nothing to compile.
2. **Jarvis Instagram Helper (the Android app).** A small separate app in the `android` folder. It lets Jarvis find people on Instagram, type and send messages, and post your newest photo to your story, always asking you first. GitHub builds the installable file (an "APK") for you.

You can use Part 1 on its own. Part 2 is optional.

---

## Part 1: Put Jarvis on the internet and on your phone

### 1. Put the files on GitHub

1. Sign in at github.com. Click **+** (top right) then **New repository**.
2. Name it exactly `jarvis`. Choose **Public**. Click **Create repository**.
3. On the new repository page click **uploading an existing file** (or **Add file** then **Upload files**).
4. On your computer, open the unzipped `jarvis` folder. Select **everything inside it** (the folders `android`, `icons`, `js`, plus the loose files) and drag it into the browser page.
5. Scroll down and click **Commit changes**.

Hidden items: the folder `.github` and the file `.nojekyll` start with a dot, so some computers hide them. If you don't see `.github` in your repo after uploading, click **Add file**, then **Create new file**, type `.github/workflows/build-apk.yml` as the name, paste in the contents of that file from the zip, and commit. (Only Part 2 needs it.)

**Never put your Claude key anywhere in these files.** The repo is public. You'll type the key into the app on your phone instead, and it stays there.

### 2. Turn on GitHub Pages

1. In your repo click **Settings**, then **Pages** in the left list.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Set **Branch** to `main` and the folder to `/ (root)`. Click **Save**.
4. Wait a minute or two and refresh. The page shows your address:
   `https://YOUR-GITHUB-NAME.github.io/jarvis/`

### 3. Get a Claude key (this is what makes Jarvis think)

1. Go to **console.anthropic.com** and sign in or create an account.
2. Add a small amount of credit under **Billing** (for example $5 to $10). Leave automatic top-up off if it's offered. That gives you a built-in ceiling on spending.
3. Open **API keys**, create a key, and copy it. It starts with `sk-ant-`. You only see it once.
4. If the Console offers a monthly **spend limit** for your workspace, set one. Menu names change now and then, so look under Billing and Limits.

Anyone who gets hold of the key can spend your credit, so don't share it or post it anywhere.

### 4. Install and set up on your phone

1. On your Samsung phone, open Chrome and go to your address from step 2.
2. Tap the Chrome menu (three dots) then **Install app** (or **Add to Home screen**). Jarvis gets its own icon.
3. Open Jarvis, tap the gear, paste your key, and tap **Test connection**. You should see a success message.
4. Pick a voice, speed and pitch. Tap a sound style to hear it.
5. Tap the power button, then tap the orb and talk.

Things to try: "What's the weather tomorrow?", "Set a timer for ten minutes", "Remember that my sister's birthday is the 3rd of May", "Open Maps and take me to the nearest pharmacy", "Add dinner with Sam on Friday at 7 to my calendar", "Have Claude build me a recipe page".

### Honest limits of the web app

- **Opening other apps needs a tap.** Android only lets a website open another app within a few seconds of you touching the screen. When Jarvis needs to open something, a big pulsing button appears. Tap it and the app opens.
- **Timers only ring while Jarvis is open** on your screen. They are not alarms from the clock app.
- **Instagram direct messages can't be pre-filled by a link.** In Part 1, Jarvis copies your message so you can paste it. Part 2 solves this properly.
- **"Call Claude"** opens the Claude app. There's no official link that starts voice mode, so you tap the voice button yourself.
- Calendar events are prepared for you to save (an "Add to calendar" button). Jarvis doesn't have access to your calendar.

---

## Part 2: The Instagram helper app (optional)

### Please read this first

- Instagram's rules don't allow automation. Using it can get an account limited or banned. The helper tries to lower that risk by working slowly like a patient person and by capping itself at **10 messages or stories an hour, 40 a day, and at least 30 seconds apart**. It cannot make the risk zero. Use your own account, for yourself, and never for bulk messages.
- It **asks before sending or posting** unless you switch that off. Leave it on.
- It was written without a real phone to test on. Instagram changes its screens often. Expect to fix wording now and then (see "If something stops working").
- The helper can only see Instagram. Nothing else on your phone.

### 1. Let GitHub build the app

Uploading the files in Part 1 already starts the build. To check:

1. In your repo click **Actions**. You should see **Build Android helper (APK)** running (yellow dot) or finished (green tick). It takes a few minutes.
2. If it's not there or didn't run, click it, then **Run workflow**.
3. If it shows a red cross, open it and copy the error text. Send it to me and I'll fix it. I couldn't run the real build here, so a first-time hiccup is possible.

### 2. Install it on your phone

1. On your phone's Chrome, open your repo and click **Releases** (right side), then **Jarvis Instagram Helper (latest)**.
2. Tap **jarvis-instagram-helper.apk** to download it.
3. Open the downloaded file. Android will say Chrome isn't allowed to install apps. Tap **Settings**, allow it, go back, and tap **Install**.
4. If Google Play Protect warns about an unknown app, tap **More details** then **Install anyway**. That's expected for apps installed outside the Play Store.
5. Open **Jarvis Instagram Helper**.

### 3. Switch on its permissions

The app's own screen walks you through this:

1. Tap **1. Open Accessibility settings**. On Samsung, look under **Installed apps**. Tap **Jarvis Instagram Helper** and switch it on. Read and accept the prompt.
2. **If the switch is greyed out** or says "Restricted setting": go back to the helper, tap **Open this app's App info**, tap the three dots at the top right, choose **Allow restricted settings**, then repeat step 1.
3. Tap **2. Allow photo access** and choose **Allow all**. This is only for stories.
4. The top of the screen should now show green ticks.
5. In Jarvis, open Settings and switch on **Use the helper app**.

### 4. Use it

Say things like:

- "Message sam_k on Instagram: running ten minutes late."
- "Find Priya Shah on Instagram."
- "Post my latest photo to my Instagram story."

A pop-up asks "Send this Instagram message?" or "Post your latest photo to your story?" Tap **Send** or **Post**, or **Cancel**. While the helper is working, a red pill appears at the top of the screen. Tap it to stop.

You can also test everything from the helper app's own screen, without Jarvis.

### If something stops working

Instagram occasionally renames buttons. The helper looks for words like "Message", "Send" and "Search".

1. In the helper, tap **Capture Instagram screen**. You have 8 seconds to switch to Instagram and open the screen that's failing.
2. Open the helper again and tap **Show the last screen map**, then **Copy the screen map**.
3. Send it to me. It lists the exact words on screen. (Check for private names first. It cuts each label to 40 characters.)

The words live in one small file, `Labels.kt`, so a fix is usually a one-line change.

### Updating later

Every build is signed with a new throwaway key, so Android won't install an update over the old one. **Uninstall the old helper first**, then install the new one. You'll redo the permission steps.

---

## What's in this repo

| Folder or file | What it is |
|---|---|
| `index.html`, `style.css`, `js/` | The Jarvis web app |
| `manifest.webmanifest`, `sw.js`, `icons/` | Makes it installable and quick to open |
| `android/` | The Instagram helper app's code |
| `.github/workflows/build-apk.yml` | The recipe GitHub uses to build the APK |

Your settings, key and memories are stored only in the browser on your phone. **Settings, then Erase everything** clears them.
