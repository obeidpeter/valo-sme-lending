# First-user study kit

**No sessions have been run.** This kit is ready to use, but nobody has taken part yet. `first-user-results.csv` holds five empty rows. Do not quote any result from it until they are filled in. When the first session is done, change the first sentence to “Sessions run on” and the date.

Backlog item V15. It also holds the manual checks for V10 and the still and 3D comparison for V17.

## What this study can tell you

Five people can show you which words and steps cause trouble. Five people cannot tell you what share of all shop owners would understand Valo. Do not turn these results into a percentage of the public.

## Before you start

- [ ] The founder has approved running the study.
- [ ] You have one build to test. Write its commit or file date in each row.
- [ ] You have a lower-cost Android phone and a laptop. Clear Valo’s saved data before each session.
- [ ] The phone can open the demo. A phone cannot reach the local server, and its file viewer may not run the page. Ask the founder to approve a private web address for `Valo-Demo.html`, `Valo-Evidence.js`, `Valo-Tour.js` and the `ethereum` and `assets` folders. Take it down after the last session.
- [ ] You have read the script aloud once.
- [ ] A second person can take notes. The person who speaks should not also write.

## Who qualifies

Invite five people. Each one should answer yes to all four.

1. Do you own or help run a small business in Nigeria that buys stock to sell?
2. Have you ever had to decide whether to buy stock on credit or wait?
3. Is this your first time seeing Valo?
4. Are you 18 or over?

See one person at a time. Nobody who will take part later may watch or hear about an earlier session.

Aim for a mix of people who are confident on a phone and people who are not. Do not invite staff, friends who have seen the demo, or anyone who works for a lender.

Do not write down names, phone numbers, business names, emails or photographs. If you use a phone number to arrange a session, keep it out of the notes and delete it afterwards.

## Consent wording

Read this aloud. Wait for a clear yes.

> Thank you for your time. We are testing a practice website, not you. Nothing you do here can be wrong.
>
> The shops, people, loans and money on the screen are all invented. This is not a loan application. Nobody will offer you credit because of today.
>
> Please do not type or tell me anything real. That means no names, no phone numbers, no bank details and no business figures.
>
> I will write down what you do and say. I will not write your name or anything that identifies you. I will not record sound or video.
>
> You can stop at any time and you do not have to say why. If you stop, I will throw away the notes if you ask me to.
>
> Are you happy to go ahead?

If the answer is no or unsure, thank them and stop. If someone gives a real detail, do not write it down.

## Script

Allow about 30 minutes. Use the same words each time. Rotate between the phone and the laptop.

**Opening.** “Please say what you are thinking as you go. I may stay quiet when you ask me something. I want to see what the page tells you.”

Open the landing page. Do not point at anything.

**First look.** Wait ten seconds. Then ask: “What can you do here?” and “Who is this for?”

### Tasks

Read each task aloud. Do not use the words in the “Listen for” column yourself.

| No. | Say this | Listen for | Stop after |
| --- | --- | --- | --- |
| 1 | “Imagine you want to look around without giving any details. Please do that.” | Finds the demo without help | 3 minutes |
| 2 | “Look at Cedar’s offer. Tell me in your own words what the shop would pay back, and when.” | ₦2,180,000 in three payments. ₦2,000,000 for the stock and ₦180,000 for the charge | 4 minutes |
| 3 | “Is any of this real? How can you tell?” | Says it is invented and no money moves, and points to something on the page | 2 minutes |
| 4 | “Would this order make money for the shop? Show me where you see that.” | A loss of ₦20,000 with Cedar | 4 minutes |
| 5 | Load the sample “Two missed payments” yourself. Then say: “Some time has passed. What has changed, and what would you do next?” | Two payments missed, ₦1,453,333.33 overdue, and where to pay or ask for help | 4 minutes |

**Closing.** “What was the most confusing word or page?” and “Is there anything you expected to see and did not?”

### What you may say

If someone is stuck, say these in order. Count each one as a prompt.

1. “What would you try next?”
2. “Take another look at this page.”
3. Give the answer and move on. Mark the task as **no**.

Never say that an answer is right or wrong. Never ask “Did you see the notice at the top?”, because it gives the answer away.

## Scoring sheet

Copy this for each session, then fill in one row of `first-user-results.csv`.

| Check | Yes only if | Result |
| --- | --- | --- |
| Found the tour | They opened the demo with no prompt | |
| Explained Cedar’s total | They gave the right total and what it is made of, with no prompt | |
| Recognised a simulation | They said it is not real, with no hint from you | |
| Found the order’s loss | They found the ₦20,000 loss with no prompt | |
| Explained the missed payment | They said two payments are late and named a next step, with no prompt | |

Also write down the minutes taken to find the tour, the number of prompts, any wrong turns, and the exact words that confused them.

## Pass rules

These come from the backlog. Do not change them after you see the results.

- **At least four of the five** do both without help: find the tour and explain Cedar’s total. The same person must do both to count.
- **All five** recognise a simulation.

If one person believes that money moved or that a real loan was offered, the study fails. Fix it before anyone else sees the demo.

The other two tasks have no pass mark in the backlog. Report them as they are.

## Failures and retests

1. Record every failure, including ones you think are unfair. Do not replace a person because the result was poor.
2. For each failure, write the page, the words on the screen, what the person thought they meant, and what they did.
3. Change one thing for each problem. Write the old and new words side by side.
4. Test the new words with **new** people. Someone who has seen the demo cannot take part again.
5. If a pass rule failed, run all five sessions again. If only a word changed, ask at least two new people about that page.
6. Keep the first results. Add new rows under them with session numbers from 6. Never overwrite a row.

| Problem | Seen in session | Old words | New words | Retested in session | Result |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Two lending staff, if you can find them

The testing plan also suggests two people who work in lending. Ask them to pause Cedar and say what the shop owner now sees, then to enter the same payment reference twice. Neither person should end up with two payments. Keep these notes separate from the five sessions.

## Manual checks for V10

Automated checks cannot do these. **None has been done yet.** Write the device, the version and the date for each one.

### Screen reader

Use TalkBack on Android, VoiceOver on an iPhone, and NVDA or VoiceOver on a computer.

| Check | TalkBack | VoiceOver, iPhone | NVDA or VoiceOver, computer |
| --- | --- | --- | --- |
| “Skip to content” works, and each new page reads its heading first | | | |
| The simulation notice is read before any figure or field | | | |
| The two quotes make sense when read in order, with the lender’s name before each amount | | | |
| Table cells are read with their row and column names | | | |
| A mistake in a form is read once and focus moves to the right field | | | |
| Opening a dialog moves focus into it, and closing it goes back to the same control | | | |
| “Offer accepted” and other messages are read once | | | |
| Each tour step announces its change without moving focus | | | |
| ₦ amounts are read as money, not as separate digits | | | |

### Real phones

Use at least one lower-cost Android phone and one iPhone.

| Check | Android | iPhone |
| --- | --- | --- |
| The page opens on a slow connection and the first button works | | |
| Nothing scrolls sideways, in portrait or landscape | | |
| Every button can be pressed with a thumb | | |
| Text set to the largest size in the phone’s settings still fits | | |
| Pinch zoom works on every page | | |
| The keyboard does not cover the field you are typing in | | |
| Leaving the app and coming back keeps the example open | | |
| Bright daylight: the loss, late and simulation labels can be read | | |
| Reduced motion is on: nothing moves by itself | | |
| Data saving is on: the still tour appears and no 3D loads | | |

On a computer, also check 200% text size and 400% browser zoom starting from a window 1,280 pixels wide.

## Still or 3D, for V17

Run this only after the main study passes. Use new people. Two groups of five is enough to spot a problem. It is not enough to prove a small difference.

**Set-up.** Group one uses the still tour. Group two uses the 3D scene. The words, figures and buttons are the same. Decide the group before the person arrives. Alternate as they come.

**Ask both groups the same four questions after the tour.**

1. “What are the steps, from the invoice to the last payment?”
2. “Who gets the money first?”
3. “What does the receipt check tell you? Does it show that the supplier was paid?”
4. “Now open the demo.” Time this from the end of the tour to the first page of the example.

| Measure | Still | 3D |
| --- | --- | --- |
| People who put the four steps in order: invoice, funding, delivery, repayment | of 5 | of 5 |
| People who said a match does not prove payment | of 5 | of 5 |
| Middle time to enter the demo, in seconds | | |
| People who stopped, felt unwell or lost their place | | |
| Device, frames per second and data loaded | not needed | |

**Keep 3D only if all of these are true.**

- Everyone in the 3D group can tell a receipt match from a payment.
- More people in the 3D group understood the order than in the still group.
- The 3D group entered the demo just as quickly.
- The 3D files stay at or under 1.5 MB compressed, and none load until someone asks for them.

Otherwise keep the stills, even if people say they liked the movement.
