# ZeroPoint Copy Pasta

<p align="center">
  <img src="image.png" alt="A ziti noodle in a chef's hat with a scraggly mustache, tossing ones and zeros in a frying pan" width="320">
</p>

A Tampermonkey userscript that restores copy and paste between your computer
and a Skillable (labondemand.com) lab VM when the lab is embedded in the
Zero-Point Security course player.

This is an unofficial tool. It is not affiliated with or endorsed by
Zero-Point Security, Skillable, or the makers of the lab's remote desktop
client.

**No support is provided.** The script is published as-is in case it is useful
to someone else. Issues and pull requests may go unanswered, and it may stop
working whenever the course platform or the lab client changes. See
[No support, no warranty](#no-support-no-warranty).

## Symptom

Text copied on the host cannot be pasted into the lab VM, and text copied in
the VM never reaches the host. The browser console on the lab tab shows:

```
clipboard-read: denied
clipboard-write: denied
```

## Cause

The lab VM is displayed by an HTML5 RDP client (Spark View, loaded as
`hi5core_min.js` and `rdp_min.js`) that has clipboard sync built in. When it
connects, it asks the browser whether it may use the clipboard, and the
browser says no.

The site's clipboard permission in Chrome is not the reason. The reason is how
the lab is embedded:

```
www.zeropointsecurity.co.uk/path-player      course page (top)
  iframe #playerFrame                        lesson content
    iframe #iframePage                       lab client on labondemand.com
      iframe #consoleIFrame                  VM display (the RDP client)
      iframe #instructionsIFrame, ...
```

A page inside a cross-origin iframe may only use the clipboard if the iframe's
`allow` attribute delegates `clipboard-read` and `clipboard-write`. The course
player creates its frame with:

```
allow="autoplay *; camera *; microphone *; fullscreen *"
```

Clipboard is not in that list, so the browser refuses it for the lab whatever
the site setting says, and the RDP client never starts its clipboard sync.

## Fix

The script adds `clipboard-read *; clipboard-write *` to the `allow` attribute
of the frames that embed the lab, then reloads the lab frame once, because the
browser reads that attribute when the frame navigates.

With the script running, the same console lines read:

```
Async clipboard enabled.
clipboard-read: granted
clipboard-write: granted
```

The script does not implement clipboard sync. It removes the browser-side
block so the lab client's own sync can run.

## Requirements

- A Chromium-based browser. Developed and tested in Chrome.
- The [Tampermonkey](https://www.tampermonkey.net/) extension.

## Install

1. Open the raw script:
   <https://raw.githubusercontent.com/watson0x90/zp-copy-pasta/main/zp-copy-pasta.user.js>.
   Tampermonkey offers to install any file ending in `.user.js`.
2. Confirm the install.
3. Reload the course page and start the lab.

To install by hand instead, create a new script in Tampermonkey, replace its
contents with the contents of `zp-copy-pasta.user.js`, and save.

Tampermonkey checks the same URL for updates.

## Usage

A badge at the far right of the course player's nav bar shows the state:

| Badge | Meaning | What to do |
|---|---|---|
| Lab clipboard: on (green) | Sync is enabled | Nothing |
| Lab clipboard: click Allow (amber) | The browser will ask for clipboard access | Click Allow |
| Lab clipboard: blocked in Chrome (red) | Clipboard is blocked in site settings | Set Clipboard to Allow for the site, then reload |
| Lab clipboard: blocked, press F5 (red) | The lab loaded before the fix applied | Reload the page once |

The badge only appears on lessons that contain a lab.

If a paste gives old text, click once inside the VM after copying on the host
and paste again. The browser only lets a page read the clipboard while that
page has focus. The same applies when copying out of the VM.

## How it works

- Runs at `document-start` on `*.zeropointsecurity.co.uk` and
  `*.labondemand.com`, in every frame.
- Watches each document for iframes with a `MutationObserver`. Frames with no
  real URL (`about:blank`, `srcdoc`) get no copy of a userscript, so their
  documents are watched from the parent.
- Fixes the course player frame (`#playerFrame`) and any iframe whose `src` is
  on `labondemand.com` and on a different origin from the page that holds it.
  Same-origin frames inherit the permission and are left alone.
- Stops after three fixes on the same iframe, so a page that keeps resetting
  the attribute cannot cause a reload loop.
- Each lab frame checks its own permission and posts a one-word status to the
  top page. The top page accepts those messages only from `labondemand.com`
  origins and shows the most blocked state as the badge.

## Scope and limits

- The script only changes a browser-side permission. It does not get around
  restrictions set on the lab's server. If the lab provider has disabled
  clipboard redirection there, the badge can be green and text still will not
  transfer in that direction.
- It runs only on the two sites listed above and sends no data anywhere. The
  only message it posts is the status word from the lab frame to the page that
  embeds it.
- You are responsible for using it within your course's terms of use.
- The frame ids and the nav bar class (`.-default-course-player-nav`) come
  from the course platform and may change. The fix for lab iframes keys off
  the `labondemand.com` URL, so it should survive that. The badge would fall
  back to the top right corner of the page.

## Troubleshooting

Open DevTools on the lab tab and look at the Console.

- Lines starting with `[ZP Copy Pasta]` show what the script did.
- `clipboard-read: granted` from `hi5core_min.js` means the lab client is
  allowed to sync. `denied` means it is still blocked: reload the page, and if
  it stays denied, check that the script is enabled in Tampermonkey.
- No `[ZP Copy Pasta]` lines at all means the script did not run on the page.

## No support, no warranty

This project is not maintained as a product. There is no support, no promise
of fixes, and no guarantee that it works with your course, your browser, or
any future version of the course platform or lab client. Use it at your own
risk. If it breaks, the source is short and commented, and you are welcome to
fork it.

## License

Released under the [MIT License](LICENSE).
