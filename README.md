# I.T. Never Ends: screen reader support

Makes [I.T. Never Ends](https://store.steampowered.com/app/4225400/) playable with a screen reader. The game is a web page
inside its own window, so your screen reader treats it like one: browse mode, focus mode, buttons, headings and dialogs all
work the way you are used to. There is no separate voice and no menu navigation to learn.

## Requirements

- Windows and I.T. Never Ends from Steam (made for version 2.7.85)
- A screen reader. Developed against NVDA
- Headphones or stereo speakers for the minigames

## Install

1. Download the zip from the [latest release](https://github.com/ogomez92/itneverends-a11y/releases/latest) and extract all of it.
2. Close the game and run `Install.cmd`. It finds the game through Steam. Windows may ask you to confirm, because the file
   came from the internet.
3. Start the game from Steam as usual.

**After a game update** the mod may be gone, because Steam puts the original file back. Run `Install.cmd` again.
To remove the mod, run `Uninstall.cmd`. Your saves are not touched either way.

## Playing

- **Tickets**: focus lands on each new ticket. Your two replies are buttons: Tab to one and press Enter. The outcome is read,
  Enter continues, and changes to your metrics are announced.
- **Inbox and network** become buttons when they need attention. Packet loss only goes down when you win a network game, and
  the run ends if it stays at 100%, so do it when it is offered.
- **Dialogs** close with Escape.
- Lines with a recorded voice are not read on top of it. The text is there to read whenever you want.

### Minigames by ear

The sounds always mean the same: **left and right is where a thing is, higher is further up the screen, faster and louder is
closer.** Settings has a "Minigame sounds" group with the volume and a button to hear each sound. Lower the game's music.

| Game | Keys | What you hear |
|---|---|---|
| Packet router: cross 20 lanes | Arrows | The high hum is traffic in the lane ahead, the low hum the lane behind. A rattle means that spot is taken right now, so go when it stops. Harsh pings are traffic coming at you in your own lane. No time limit. |
| Cable connect: no crossing cables | Up and down choose a plug, Enter picks it up, arrows carry it, Enter says where you are, Escape puts it back. Left or right repeats the layout. | A wooden bell is the socket for your cable, a rattle is another cable next to you. The 60 seconds start when you pick up the first plug, so plan first. |
| Firewall | Left and right aim, Space fires | Harsh pings are attackers. They get lower and faster as they fall. A sharp tick means one is in your line of fire. |
| Stacker | Space | The first Space lays the base. Then a hum slides with the block, and a sharp tick sounds when it is exactly over the tower. |
| Spam filter | Space or Enter stops the meter | A clear tone is keep, a low buzz is spam. The buzz is longest at the right end and the clear tone at the left end. |
| VERA's choir | Arrows | VERA sings; repeat it. Each direction has its own words. |
| Snake | Arrows | A wooden bell is the food, a sharp tick means you are in line with it, a rattle is a wall or your tail. |
| Redaction | Enter on each word to black it out | The document is read first. |

One thing differs from playing with a mouse: in the cable game another cable is solid, so you bump into it instead of
crossing it and losing on the spot.

## Status

Every scene of the main story has been played, in sections, up to the final choice and its ending, using only what the mod exposes, along with
the menus, story scenes, VERA's scenes, Riley's messenger, performance reviews and every minigame. The minigames were tested
with a program that only gets the sounds and the spoken text, with a person's reaction time.

- Cable connect and the firewall can be won reliably. The router is hard: about one try in three.
- **It has not been tested by a blind player yet.** How it sounds, and whether anything is said twice or too much, can only be
  judged by ear. [Reports](https://github.com/ogomez92/itneverends-a11y/issues) are very welcome.
- Not tested: the new employee onboarding, retiring, the desktop shortcuts and Twitch mode.
