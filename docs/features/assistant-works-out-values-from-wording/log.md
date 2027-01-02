# Factory log: assistant-works-out-values-from-wording

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2027-01-02T09:45:40.962Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-6 | 14/12606/485821/102646 | 81.6s |
| 2027-01-02T09:53:20.618Z | dispatch | - | story-write | 2 | done | claude-sonnet-5-6 | 12/2696/336089/72666 | 18.8s |
| 2027-01-02T10:34:55.511Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-6 | 44/73914/6689444/436006 | 463.0s |
| 2027-01-02T10:37:43.385Z | dispatch | - | spec-verify | 1 | fail | claude-sonnet-5-6 | 38/26150/4016023/321009 | 161.4s |
| 2027-01-02T10:41:24.513Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-6 | 24/34349/1945355/297963 | 219.9s |
| 2027-01-02T10:44:44.317Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-6 | 32/33600/2859414/237840 | 198.7s |
| 2027-01-02T10:47:50.451Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-6 | 20/8590/1074956/120039 | 125.9s |
| 2027-01-02T10:49:12.661Z | red | 1 | - | - | pass | - | - | - |
| 2027-01-02T10:53:58.658Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-6 | 20/18682/1052939/148946 | 285.3s |
| 2027-01-02T10:56:23.178Z | gate | 1 | - | - | pass | - | - | - |
| 2027-01-02T10:56:23.372Z | commit | 1 | - | 1 | committed | - | - | - |
| 2027-01-02T10:57:27.897Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-6 | 24/8073/1317126/126776 | 57.3s |
| 2027-01-02T10:57:34.958Z | red | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:02:32.387Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-6 | 16/34392/868827/163755 | 296.5s |
| 2027-01-02T11:03:51.565Z | gate | 2 | - | - | fail | - | - | - |
| 2027-01-02T11:05:22.093Z | dispatch | 2 | fix | 2 | done | claude-sonnet-5-6 | 10/1865/376669/87812 | 89.6s |
| 2027-01-02T11:06:39.982Z | gate | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:08:30.260Z | dispatch | 2 | risk-review | 2 | fail | claude-sonnet-5-6 | 14/15751/552751/118519 | 109.4s |
| 2027-01-02T11:08:30.261Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T11:09:55.103Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-6 | 18/7189/874010/106492 | 46.9s |
| 2027-01-02T11:11:40.768Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-6 | 16/8024/883158/57271 | 56.5s |
| 2027-01-02T11:11:47.960Z | red | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:25:13.654Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-6 | 34/48946/2419879/120053 | 804.8s |
| 2027-01-02T11:26:29.455Z | gate | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:28:25.744Z | dispatch | 2 | risk-review | 1 | fail | claude-sonnet-5-6 | 14/16674/556742/115992 | 115.5s |
| 2027-01-02T11:31:04.744Z | dispatch | 2 | fix | 2 | done | claude-sonnet-5-6 | 8/11445/362395/48783 | 158.2s |
| 2027-01-02T11:32:29.492Z | gate | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:35:10.046Z | dispatch | 2 | risk-review | 2 | fail | claude-sonnet-5-6 | 18/22947/883007/91804 | 159.9s |
| 2027-01-02T11:35:10.047Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T11:37:04.574Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-6 | 24/9490/1140854/110942 | 62.7s |
| 2027-01-02T11:38:31.579Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-6 | 18/6408/910687/35660 | 41.9s |
| 2027-01-02T11:38:39.829Z | red | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:41:36.157Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-6 | 12/11663/586777/54173 | 175.4s |
| 2027-01-02T11:42:46.117Z | gate | 2 | - | - | pass | - | - | - |
| 2027-01-02T11:45:44.997Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-6 | 14/24730/587952/71201 | 177.9s |
| 2027-01-02T11:45:45.208Z | commit | 2 | - | 1 | committed | - | - | - |
| 2027-01-02T11:49:07.103Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-6 | 20/15958/1358361/178258 | 189.0s |
| 2027-01-02T11:50:43.760Z | red | 3 | - | - | pass | - | - | - |
| 2027-01-02T11:55:39.714Z | dispatch | 3 | implement | 1 | blocked | claude-sonnet-5-6 | 22/23946/1469802/170052 | 295.1s |
| 2027-01-02T11:56:32.346Z | dispatch | - | spec-revise | 4 | done | claude-sonnet-5-6 | 18/6299/827923/105335 | 45.1s |
| 2027-01-02T12:01:23.232Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-6 | 30/26708/2325780/141617 | 246.8s |
| 2027-01-02T12:03:06.590Z | red | 3 | - | - | pass | - | - | - |
| 2027-01-02T12:08:21.401Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-6 | 24/23946/1688578/114954 | 313.9s |
| 2027-01-02T12:10:57.032Z | gate | 3 | - | - | pass | - | - | - |
| 2027-01-02T12:12:19.766Z | dispatch | 3 | risk-review | 1 | pass | claude-sonnet-5-6 | 14/12276/614267/141535 | 82.0s |
| 2027-01-02T12:12:19.931Z | commit | 3 | - | 1 | committed | - | - | - |
| 2027-01-02T12:16:42.501Z | dispatch | 4 | tests | 1 | done | claude-sonnet-5-6 | 28/30976/2427499/221313 | 249.6s |
| 2027-01-02T12:17:58.685Z | red | 4 | - | - | pass | - | - | - |
| 2027-01-02T12:31:58.842Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-6 | 28/32644/2318949/198091 | 839.3s |
| 2027-01-02T12:34:14.948Z | gate | 4 | - | - | fail | - | - | - |
| 2027-01-02T12:38:46.506Z | dispatch | 4 | fix | 2 | done | claude-sonnet-5-6 | 14/4929/628329/99540 | 270.5s |
| 2027-01-02T12:41:16.621Z | gate | 4 | - | - | pass | - | - | - |
| 2027-01-02T12:44:02.351Z | dispatch | 4 | risk-review | 2 | pass | claude-sonnet-5-6 | 22/23551/1363328/182537 | 164.7s |
| 2027-01-02T12:44:02.583Z | commit | 4 | - | 2 | committed | - | - | - |
| 2027-01-02T12:52:13.855Z | dispatch | 5 | tests | 1 | done | claude-sonnet-5-6 | 42/56182/4864237/335271 | 479.9s |
| 2027-01-02T12:55:41.025Z | red | 5 | - | - | pass | - | - | - |
| 2027-01-02T13:05:01.562Z | dispatch | 5 | implement | 1 | done | claude-sonnet-5-6 | 26/29423/2192504/223524 | 559.5s |
| 2027-01-02T13:09:33.485Z | gate | 5 | - | - | fail | - | - | - |
| 2027-01-02T13:13:34.834Z | dispatch | 5 | fix | 2 | done | claude-sonnet-5-6 | 18/4719/887180/112693 | 240.3s |
| 2027-01-02T13:17:38.021Z | gate | 5 | - | - | pass | - | - | - |
| 2027-01-02T13:20:12.872Z | dispatch | 5 | risk-review | 2 | pass | claude-sonnet-5-6 | 22/22498/1468502/206225 | 154.0s |
| 2027-01-02T13:20:13.131Z | commit | 5 | - | 2 | committed | - | - | - |
| 2027-01-02T13:23:11.668Z | dispatch | 6 | tests | 1 | done | claude-sonnet-5-6 | 40/28459/3947409/241107 | 167.8s |
| 2027-01-02T13:25:21.632Z | red | 6 | - | - | pass | - | - | - |
| 2027-01-02T13:36:18.131Z | dispatch | 6 | implement | 1 | done | claude-sonnet-5-6 | 30/39762/2409611/208421 | 655.8s |
| 2027-01-02T13:39:39.274Z | gate | 6 | - | - | fail | - | - | - |
| 2027-01-02T13:42:39.448Z | dispatch | 6 | fix | 2 | blocked | claude-sonnet-5-6 | 18/7331/889636/111444 | 179.2s |
| 2027-01-02T13:43:26.043Z | dispatch | - | spec-revise | 5 | done | claude-sonnet-5-6 | 18/5444/809849/117708 | 39.7s |
| 2027-01-02T13:48:15.320Z | dispatch | 6 | tests | 1 | done | claude-sonnet-5-6 | 30/25128/2308192/129427 | 237.9s |
| 2027-01-02T13:49:56.767Z | red | 6 | - | - | pass | - | - | - |
| 2027-01-02T13:57:27.526Z | dispatch | 6 | implement | 1 | done | claude-sonnet-5-6 | 22/35859/1692812/157623 | 449.8s |
| 2027-01-02T14:00:17.768Z | gate | 6 | - | - | pass | - | - | - |
| 2027-01-02T14:02:33.404Z | dispatch | 6 | risk-review | 1 | fail | claude-sonnet-5-6 | 16/19341/930491/184395 | 134.8s |
| 2027-01-02T14:06:30.422Z | dispatch | 6 | fix | 2 | done | claude-sonnet-5-6 | 26/7904/1415035/52054 | 236.3s |
| 2027-01-02T14:09:50.423Z | gate | 6 | - | - | fail | - | - | - |
| 2027-01-02T14:09:50.425Z | stop | - | - | - | task-failed-twice | - | - | - |
| 2027-01-02T14:12:20.342Z | dispatch | 6 | fix | 3 | done | claude-sonnet-5-6 | 12/1412/452891/73204 | 78.1s |
| 2027-01-02T14:15:20.179Z | gate | 6 | - | - | pass | - | - | - |
| 2027-01-02T14:17:07.980Z | dispatch | 6 | risk-review | 2 | fail | claude-sonnet-5-6 | 16/14999/888658/174087 | 107.0s |
| 2027-01-02T14:17:07.982Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T14:19:13.911Z | dispatch | 6 | tests | 2 | done | claude-sonnet-5-6 | 30/10013/1696034/123042 | 72.5s |
| 2027-01-02T14:23:31.163Z | dispatch | 6 | fix | 4 | done | claude-sonnet-5-6 | 14/8385/666020/114024 | 256.0s |
| 2027-01-02T14:26:34.296Z | gate | 6 | - | - | pass | - | - | - |
| 2027-01-02T14:28:50.165Z | dispatch | 6 | risk-review | 2 | fail | claude-sonnet-5-6 | 14/19655/768275/129680 | 134.8s |
| 2027-01-02T14:28:50.168Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T14:29:52.860Z | dispatch | 6 | tests | 3 | done | claude-sonnet-5-6 | 14/3021/559935/81984 | 24.8s |
| 2027-01-02T14:33:31.458Z | dispatch | 6 | fix | 5 | done | claude-sonnet-5-6 | 18/9435/953847/130730 | 217.3s |
| 2027-01-02T14:36:12.554Z | gate | 6 | - | - | pass | - | - | - |
| 2027-01-02T14:38:27.269Z | dispatch | 6 | risk-review | 2 | pass | claude-sonnet-5-6 | 14/19376/803034/136550 | 134.0s |
| 2027-01-02T14:38:27.553Z | commit | 6 | - | 2 | committed | - | - | - |
| 2027-01-02T14:40:56.544Z | dispatch | 7 | tests | 1 | done | claude-sonnet-5-6 | 30/13045/1906856/145599 | 128.4s |
| 2027-01-02T14:41:48.159Z | red | 7 | - | - | pass | - | - | - |
| 2027-01-02T14:45:39.770Z | dispatch | 7 | implement | 1 | done | claude-sonnet-5-6 | 18/17646/1073447/165079 | 230.7s |
| 2027-01-02T14:47:37.248Z | gate | 7 | - | - | fail | - | - | - |
| 2027-01-02T14:49:46.106Z | dispatch | 7 | fix | 2 | done | claude-sonnet-5-6 | 8/1840/277014/78390 | 127.9s |
| 2027-01-02T14:51:45.749Z | gate | 7 | - | - | pass | - | - | - |
| 2027-01-02T14:54:17.269Z | dispatch | 7 | risk-review | 2 | fail | claude-sonnet-5-6 | 28/21972/1862731/183730 | 150.5s |
| 2027-01-02T14:54:17.272Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T14:55:46.905Z | dispatch | 7 | tests | 2 | done | claude-sonnet-5-6 | 14/5186/604248/93401 | 37.8s |
| 2027-01-02T15:00:51.880Z | dispatch | 7 | fix | 3 | done | claude-sonnet-5-6 | 16/7640/747509/105313 | 303.7s |
| 2027-01-02T15:02:56.281Z | gate | 7 | - | - | pass | - | - | - |
| 2027-01-02T15:04:53.524Z | dispatch | 7 | risk-review | 2 | fail | claude-sonnet-5-6 | 22/16989/1245889/101540 | 116.4s |
| 2027-01-02T15:04:53.526Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T15:06:00.420Z | dispatch | 7 | tests | 3 | done | claude-sonnet-5-6 | 16/7145/690011/93367 | 47.5s |
| 2027-01-02T15:09:34.395Z | dispatch | 7 | fix | 4 | done | claude-sonnet-5-6 | 16/12143/808897/130867 | 212.7s |
| 2027-01-02T15:11:41.233Z | gate | 7 | - | - | pass | - | - | - |
| 2027-01-02T15:13:42.886Z | dispatch | 7 | risk-review | 2 | pass | claude-sonnet-5-6 | 20/17298/1117345/100204 | 120.8s |
| 2027-01-02T15:13:43.154Z | commit | 7 | - | 2 | committed | - | - | - |
| 2027-01-02T15:16:39.188Z | dispatch | 8 | tests | 1 | done | claude-sonnet-5-6 | 40/22678/3018936/198986 | 156.5s |
| 2027-01-02T15:18:45.596Z | red | 8 | - | - | pass | - | - | - |
| 2027-01-02T15:32:17.408Z | dispatch | 8 | implement | 1 | done | claude-sonnet-5-6 | 24/35324/2140941/252335 | 810.8s |
| 2027-01-02T15:35:36.330Z | gate | 8 | - | - | fail | - | - | - |
| 2027-01-02T15:35:55.515Z | dispatch | 8 | fix | 2 | blocked | claude-sonnet-5-6 | 8/2623/281122/82849 | 18.4s |
| 2027-01-02T15:36:52.024Z | dispatch | - | spec-revise | 6 | done | claude-sonnet-5-6 | 18/4562/754354/105941 | 34.5s |
| 2027-01-02T15:40:32.112Z | dispatch | 8 | tests | 1 | done | claude-sonnet-5-6 | 40/22948/3391191/166813 | 162.0s |
| 2027-01-02T15:42:32.590Z | red | 8 | - | - | pass | - | - | - |
| 2027-01-02T15:49:46.257Z | dispatch | 8 | implement | 1 | done | claude-sonnet-5-6 | 28/35528/2529045/194296 | 433.0s |
| 2027-01-02T15:53:11.129Z | gate | 8 | - | - | fail | - | - | - |
| 2027-01-02T15:56:51.648Z | dispatch | 8 | fix | 2 | done | claude-sonnet-5-6 | 12/2415/543344/25704 | 219.6s |
| 2027-01-02T16:00:10.562Z | gate | 8 | - | - | pass | - | - | - |
| 2027-01-02T16:02:16.292Z | dispatch | 8 | risk-review | 2 | fail | claude-sonnet-5-6 | 18/18711/925895/159576 | 124.8s |
| 2027-01-02T16:02:16.293Z | stop | - | - | - | risk-review-failed | - | - | - |
| 2027-01-02T16:04:25.372Z | dispatch | 8 | tests | 2 | done | claude-sonnet-5-6 | 22/8139/1147444/118098 | 56.9s |
| 2027-01-02T16:09:12.564Z | dispatch | 8 | fix | 3 | done | claude-sonnet-5-6 | 20/14890/1179456/145945 | 285.8s |
| 2027-01-02T16:12:30.784Z | gate | 8 | - | - | pass | - | - | - |
| 2027-01-02T16:14:22.897Z | dispatch | 8 | risk-review | 2 | pass | claude-sonnet-5-6 | 16/16505/901826/136906 | 111.0s |
| 2027-01-02T16:14:23.145Z | commit | 8 | - | 2 | committed | - | - | - |
| 2027-01-02T16:15:11.466Z | dispatch | 9 | tests | 1 | done | claude-sonnet-5-6 | 14/3503/647833/100317 | 26.4s |
| 2027-01-02T16:17:37.901Z | red | 9 | - | - | pass | - | - | - |
| 2027-01-02T16:22:16.762Z | dispatch | 9 | implement | 1 | done | claude-sonnet-5-6 | 24/10152/1290444/123459 | 277.9s |
| 2027-01-02T16:25:51.089Z | gate | 9 | - | - | pass | - | - | - |
| 2027-01-02T16:25:51.302Z | commit | 9 | - | 1 | committed | - | - | - |
| 2027-01-02T16:26:47.465Z | completion | 9 | - | - | e2e-pass | - | - | - |
| 2027-01-02T16:30:15.933Z | dispatch | - | feature-review | 1 | fail | claude-sonnet-5-6 | 18/29803/2087094/389962 | 207.5s |
| 2027-01-02T16:30:15.935Z | completion | 9 | - | - | review-fix | - | - | - |
| 2027-01-02T16:39:17.644Z | dispatch | 9 | fix | 2 | done | claude-sonnet-5-6 | 18/13655/1049488/142336 | 540.8s |
| 2027-01-02T16:42:50.100Z | gate | 9 | - | - | pass | - | - | - |
| 2027-01-02T16:42:50.325Z | commit | 9 | - | 2 | committed | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |
| 3 | 1 | committed |
| 4 | 2 | committed |
| 5 | 2 | committed |
| 6 | 5 | committed |
| 7 | 4 | committed |
| 8 | 3 | committed |
| 9 | 2 | committed |

Stops: risk-review-failed, risk-review-failed, task-failed-twice, risk-review-failed, risk-review-failed, risk-review-failed, risk-review-failed, risk-review-failed

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] readNumber answers 'vague' whenever the words hold 'few', 'couple', 'some' or 'several', and 'range' whenever they hold two different figures.
- Decision (implement a1): [auto] A near spelling in wordFit needs both words to be at least 4 characters long, and words holding digits fit only when they are the same.
- Decision (implement a1): [auto] monthOfWords answers null for a phrase that contains 'next', 'before' or 'after', so such a phrase is never read as a past month.
- Decision (implement a1): [auto] dayOfWords reads weekdays by their full names only, not by abbreviations such as 'fri'.

### Step 2

- Decision (implement a1): [auto] One helper, saidFigures in assistantText.ts, gives each written figure the value of the number phrase around it, and both readFacts and checkDraftedText use it to decide whether a figure was typed.
- Decision (implement a1): [auto] The draft check matches an owner or stored-text phrase against the draft figure's whole value, so a draft of "2 million" is backed by "two million" but not by "2".
- Decision (implement a1): [auto] A currency quoted only from "$", "dollars" or "bucks" is left out of a change of an entry and takes the suggested SGD in a new entry.
- Decision (implement a1): [auto] A bare weekday, whether it is the model's value or its quoted words, takes the "last" or "next" the owner wrote directly before that weekday.

### Step 3

- Decision (implement a1): [auto] `assistantClient.ts` checks the optional `marks` key once in `readReply`, apart from each kind's shape guard, so every proposal kind accepts it and a message never carries it.
- Decision (implement a1): [auto] A quoted range or vague amount counts as the owner's words for a number field even when it stops inside a longer figure; this is done in `assistantWorkedOut.ts`, as the step note asks.
- Decision (implement a1): [auto] `assistantWorkedOut.ts` gains a `marksOf` helper that leaves the `marks` key off a reply when nothing was worked out.
- Decision (implement a1): [auto] A currency mark on a spending proposal is shown in the Amount field, because that card has no currency row.
- Decision (implement a1): [auto] When no card matches, the reply is the existing card question alone, even if the month or amount was also not understood.
- Decision (implement a1): [auto] A subscription question reports an unread month only for the card-month and left-over questions, since no other question uses a month.

### Step 4

- Decision (implement a1): [auto] A section is read by the new rule only when every one of its fields declares `fact`, so the four other list sections keep the `role` checks until Step 5.
- Decision (implement a1): [auto] When a name is searched for in the owner's whole message, a scattered-letter short form counts only if the reply quoted it, because otherwise the word "at" would back the invented title "Cloud Architect". `backsName` itself is unchanged.
- Decision (implement a1): [auto] When the quoted words back only part of a name and the rest is elsewhere in the message, the mark shows the quoted words, for example "Gradening" for "Gardening planner".
- Decision (implement a1): [auto] A null value that the reply explains with `from` words is let past the shape guards so that it is asked about, including a certification's required name.
- Decision (implement a1): [auto] The `subscription-tags` suggestion block named in the Contract is not added in this Step, because that section does not yet use the new rule.
- Deviation (implement a1): The Step lists `assistantListSections.ts`, `assistantListKinds.ts`, `assistantReader.ts` and `AssistantListCards.tsx`, but only the card file needed a change among these four.
- Deviation (implement a1): `assistantListFields.ts` keeps its month and current-job role checks and now imports `monthTyped` and `CURRENT_WORDS` from `assistantWorkedOut.ts`, with the older copies deleted. `proseSafe` stays for the sections that do not yet declare facts.
- Deviation (implement a1): The four-file Verify command does not fully pass: `assistant-suggests-list-fields` E2E-13 fails only in the combined run, and it fails the same way without this Step's changes.
- Decision (fix a2): [auto] The three MANIFEST warnings need no change: assistantListSections.ts, assistantListKinds.ts and assistantReader.ts are listed in the Step, and the Step's tests and the four older specs pass without editing them.
- Decision (fix a2): [auto] The titles of certifications E2E-10, other-lists E2E-14 and suggests-list E2E-07 are back to their original wording, although their expected answers changed as the Step's notes direct.
- Deviation (fix a2): I changed how suggests-list E2E-13 runs: it now has a 120s timeout, publishes the empty database and waits for 'Cloud Engineer' to leave the public page before starting, because an earlier spec in the same run had published that title. No existing assertion or title changed.
- Deviation (fix a2): E2E-ACC-12 exceeded its 30s timeout once in the four-spec run and passed on the immediate rerun; I did not change it.

### Step 5

- Decision (implement a1): [auto] A section now lists in `resolverAsks` the stored-record keys (subscription payment and tag, repayment source) that its own resolver asks about, so an unbacked one gets the section's existing question with its options.
- Decision (implement a1): [auto] The payment denial rule and the dropping of an untyped "cash" moved from the removed `typed` extra into a small wrapper around the payment resolver in the subscriptions section file.
- Decision (implement a1): [auto] A value filled from a section's default (monthly, SGD, this month) is marked "Suggested" unless the owner typed it, and an edit that clears the renewal month with null still clears it.
- Decision (implement a1): [auto] A renewal month is backed by a typed or quoted month name, as the spec's kind table states; a month written only as a figure is now asked about.
- Deviation (implement a1): `SectionField` keeps an optional, unread `role` property, although the Step's notes say `role` goes: the experience, projects, tech stack and certifications section files still set it and are not in this Step's Files. The `FieldRole` type and the `typed` extras are removed.
- Deviation (implement a1): `src/app/components/admin/AssistantListCards.tsx` and `src/lib/admin/assistantReader.ts` are in the Step's Files but needed no change, because the list cards already pass marks and suggestions through.
- Deviation (fix a2): In e2e/assistant-fills-missing-fields-acceptance.spec.ts, E2E-ACC-12 now waits until there are two 'Proposed deletion' groups before taking the last one. Without the wait, .last() could match the first, cancelled card before the second arrived, and the test then timed out on its disabled 'Confirm delete' button. No existing assertion or expected value changed.
- Deviation (fix a2): The titles of subscriptions E2E-06, spending cards E2E-04 and E2E-15, friend repayments E2E-14, and note and subscription E2E-13, E2E-27 and E2E-28 are back to their original wording, because titles are locked. Some of them still say 'unclear' or 'refused' although their assertions now expect the question or proposal that Step 5 calls for.

### Step 6

- Decision (implement a1): [auto] The figure check for an edited post excerpt is backed by the stored title and excerpt only, not the stored body, because a body that says "Three checks" would otherwise back an invented "3 steps" and E2E-10 of the blog posts spec requires that reply to stay unclear.
- Decision (implement a1): [auto] The shared name rule does not search the owner's words for a value the assistant may word itself, so the posts reader has a small titleMark helper that marks a post title spelled out from a quoted typo or short form (E2E-27).
- Decision (implement a1): [auto] A new post's calendar date that the owner's words do not give is replaced by today inside the posts reader, because the shared day rule does this only for YYYY-MM-DD values and not for one such as "5 December".
- Decision (implement a1): [auto] A typed YYYY-MM-DD that is not a real day is still kept on the proposal, so the card shows the Blog posts section's own date problem instead of asking a question.
- Decision (implement a1): [auto] An unbacked social link name, or an unbacked link to remove, asks "What is the name of this profile?", which follows D9 literally.
- Decision (implement a1): [auto] Each social link is read on its own, so that an unbacked address is asked as "<Label> address".
- Deviation (implement a1): The profile and post families now declare facts but still list kinds as well, because assistantFamily.ts, which defines that type, is not one of this step's files.
- Decision (fix a2): [auto] The profile reader copies each `social` from entry that names a list item into a `label` entry, so the shared rule in assistantWorkedOut.ts stays unchanged; earlier replies' entries are treated the same way.
- Deviation (fix a2): The risk reviewer's post address note is not fixed: a post-add with a null address and quoted words still proposes the title's address marked "Suggested". Asking about it would need a fact word for a post address, and the Contract's list of fact words has none, so it would be new visible text.
- Deviation (fix a3): In e2e/overview-assistant-acceptance.spec.ts, E2E-ACC-05 now waits with `await expect(grp(page, "Proposed deletion")).toHaveCount(2);` after the second send, as the orchestrator ruled, because `.last()` could still resolve to the first, cancelled card before the second reply arrived; no title or existing assertion changed.
- Decision (fix a4): [auto] A social link on a proposal is now built from the label and address the fact reader returned, so a label the owner never said becomes the quoted word.
- Decision (fix a4): [auto] A new post's address is made from the address the fact reader returned, and an address sent as null is kept as null so that quoted words beside it are asked about.
- Decision (fix a4): [auto] A corrected post title is marked only when each of its words either stands as the same whole word in the instruction or is backed by the quoted words; this applies the orchestrator's ruling with wordFit and backsName, because searchedName is not exported and assistantWorkedOut.ts is outside this Step's files.
- Decision (fix a4): [auto] A post excerpt or body sent as null with quoted words is still treated as empty, as before, because they are drafted text and not a label, address, date or name.
- Decision (fix a5): [auto] One small helper in assistantPosts.ts drops from `suggested` any key that has a worked mark with no `value`; it runs once for a post add and once for a post change, and replaces the title-only filter.
- Decision (fix a5): [auto] The post reader renames the internal key `slug` to `address` only when it builds the question; mark keys and `suggested` keys are unchanged.

### Step 7

- Decision (implement a1): [auto] The word rule is the single function `noteWordsTyped`, which takes a flag for a new note (heading words are free) or a change (every word must be typed and no heading is added).
- Decision (implement a1): [auto] `assistantNotes.ts` has its own small copy of the post reader's `titleMark`, because `assistantPosts.ts` is not among this Step's files.
- Decision (implement a1): [auto] A target course the owner did not write no longer narrows the search for a note to change or delete, so the which-one question settles any ambiguity.
- Decision (implement a1): [auto] A note to change or delete that the owner did not name asks "What is the name of this note?".
- Decision (implement a1): [auto] When a change has both an unbacked title and an unbacked course, one question asks for both.
- Decision (implement a1): [auto] When the note goes under a main topic, no mark is shown for the course, because the main topic's course replaces it.
- Deviation (fix a2): The three restored test titles now understate what their tests assert: a wrong course, a wrong title or an unwritten main topic is now asked about, and an untyped left-out item is dropped, as D14 and Step 7 require.
- Decision (fix a3): [auto] `Heard` is now a type-only import from `assistantListFields`, and the local `draftMarks` and `wordsOf` are gone, so `checkDraftedText` is called where the marks are needed and `titleMark` tests typed words with `saidWhole`.
- Decision (fix a3): [auto] A new helper, `readEdit`, holds the read-and-ask part of a note change and returns either a message or the set values, title, main topic and marks; `buildEdit` is now under 60 lines.
- Decision (fix a3): [auto] `readEdit` finds the main topic before the course question, so a change naming a different main topic skips that question; the which-topic message still comes in its earlier place in the order.
- Decision (fix a3): [auto] The local `leftOut` guard stays although `assistantListFields` exports `isLeftOut`, because importing that value loads the module's `@/` imports and plain Node module tests then fail (E2E-23 and E2E-30).
- Decision (fix a4): [auto] The notes that fit a title for the course check are all notes whose title contains the target, not only exact title matches, so that "Ports advanced" counts beside "Ports".
- Decision (fix a4): [auto] Quoted words back a named course when `backsName` accepts them for it; quoted words that do not back it are treated like no backing.
- Decision (fix a4): [auto] A null course with quoted words counts as said but not understood and is always asked about when any note fits the title.
- Decision (fix a4): [auto] When no note fits the title, an unbacked course is left out of the not-found message.
- Decision (fix a4): [auto] A figure-marked title loses "Suggested" only when every other part of the title stands whole in the owner's words; posts are unchanged.

### Step 8

- Decision (implement a1): [auto] A left-out detail is now kept only when the owner's words hold it, using the strict typed test for every section, because the lenient test could only be reached through the removed `typedChecks`.
- Decision (implement a1): [auto] In a task change, a value is marked "Suggested" only when it differs from the stored one, so an unchanged row carries no mark.
- Decision (implement a1): [auto] Task links are read one at a time under their own key, so a link title is not judged by the task title's policy and an unbacked one asks for the note's or post's name.
- Decision (implement a1): [auto] A blank due value in a task change leaves the due date as it is, and only null clears it.
- Decision (implement a1): [auto] The list family's `facts` are built from each section's own field declarations, and the generic list kinds take the fields of every section a reply may name.
- Decision (implement a1): [auto] A task question names the task by a proposed title only when the owner wrote that title, and otherwise says "this task".
- Deviation (implement a1): `src/lib/admin/assistantListFields.ts` is not in the Step's Files list: its `factsOn` helper is now exported so the list family can declare its facts without a second copy.
- Deviation (implement a1): The section rule `typing` (in `assistantSectionKit.ts`, also set in `assistantSectionCertifications.ts`) is no longer read by anything. Both files are outside the Step, so the dead field was left in place.
- Deviation (implement a1): `assistantClient.ts` is listed in the Step but needed no change, because it already accepts `marks` and reads task changes through the updated wire guard.
- Decision (fix a2): [auto] `assistantLists.ts` repeats the three-line field filter of the private `factsOn` helper, because exporting the helper would change a file outside the Step's Files.
- Deviation (fix a2): The earlier note that `factsOn` in `assistantListFields.ts` was exported no longer applies, because that file is now unchanged.
- Deviation (fix a2): The gate's warnings about listed but untouched files need no change: `assistantClient.ts` already accepts `marks`, and the six older specs pass as they are.
- Decision (fix a3): [auto] The task's words between "of" or "for" and "to" must stay within one sentence, and a full stop inside a word such as a version number does not end it.
- Decision (fix a3): [auto] `buildEdit` is split into `readChange`, `applySprintAndLinks`, `applyTags`, `applyChecklist` and `applyValues`, and failures are still reported in the same order as before.

### Step 9

- Decision (implement a1): [auto] The wording rules are one constant, ASSISTANT_WORDING_RULES, inserted inside ASSISTANT_SYSTEM_TEXT after the opening sentences, so the acceptance test that slices that literal still sees every reply kind.
- Decision (implement a1): [auto] The reply shapes in the instruction now show a task's due and an experience entry's start and end as strings holding the owner's words, and the sentences asking for YYYY-MM or a worked-out weekday or date for a stated day were replaced; a suggested due day is still a weekday or relative object.
- Decision (implement a1): [auto] Links, email addresses and paths are still to be copied character for character, because they are exact values.
- Decision (implement a1): [auto] Each amended intent carries one bullet at the end of section 2.4 dated 2027-01-02, and OVERVIEW.md carries it as confirmed requirement 20.
- Decision (fix a2): [auto] The day reader now ignores a leading "the" and a "the" before the day number, and reads "this <weekday>" as the bare weekday, so a weekday that is today still means a week later.
- Decision (fix a2): [auto] The day reader decides on its own that a post's unbacked date becomes today's unless the words count from today; the second check in assistantPosts.ts is removed.
- Decision (fix a2): [auto] The one shared titleMark and the post and note fact reading now live in assistantWorkedOut.ts, and titleMark uses the notes' whole-word test for both.
- Decision (fix a2): [auto] One month-name reader in assistantMonth.ts now serves both the day and month readers.
- Decision (fix a2): [auto] buildReply in assistantLists.ts is split into one function for a new entry and one for a change.
- Decision (fix a2): [auto] For the review's notes, the model is now told to clear a field with null and no from entry, "two and a half thousand" reads as 2500, and the unused role and typing declarations are deleted.
- Deviation (fix a2): No test row was added for the new day wording, because the locked tests were left unchanged; I checked it with a throwaway script that I deleted afterwards.
- Deviation (fix a2): The month note about "on March 15" reading as March 2015 is not changed, because the spec requires that reading of a two-digit number.

## Totals

- Events: 138
- Wall time: 6h 57m 9s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-6 | 1612 | 1370103 | 108630203 | 11183786 |
