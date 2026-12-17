import type { DocPage } from "./types";

export const docsEn: DocPage[] = [
  {
    slug: "introduction",
    group: "overview",
    nav: "Introduction",
    title: "Introduction",
    lead: "A starting point for learning how Acme turns one video link into several short, ready-to-post videos.",
    sections: [
      {
        id: "what",
        eyebrow: "OVERVIEW",
        title: "What Acme does",
        blocks: [
          {
            kind: "p",
            text: "Acme takes a public Douyin video, splits it into scenes, and uses AI to re-edit them into several short videos — each with its own angle, a Vietnamese voiceover, and subtitles.",
          },
        ],
      },
      {
        id: "first-steps",
        eyebrow: "GETTING STARTED",
        title: "First steps",
        blocks: [
          {
            kind: "note",
            title: "Before you begin",
            text: "Your first week is on us: your first 10 videos run on Acme's own keys, so all you need is a public Douyin video link. After that, connect your own Apify and Gemini keys to keep the lowest price.",
          },
          {
            kind: "steps",
            items: [
              { title: "Paste a link", text: "Paste a complete public Douyin video URL into the field on Home.", shot: "Screenshot: the link field on Home" },
              {
                title: "Adjust settings (optional)",
                text: "Open Process settings to choose how many videos to make, how long each one should be, and which voices to use. The defaults work for most videos.",
                shot: "Screenshot: the Process settings panel",
              },
              { title: "Execute", text: "Click → or Execute. Acme runs every step for you; a run usually takes several minutes." },
              {
                title: "Review and download",
                text: "Watch each video and check the AI-written title and voiceover before you post.",
                shot: "Screenshot: finished videos ready to download",
              },
            ],
          },
        ],
      },
      {
        id: "responsibility",
        eyebrow: "GOOD TO KNOW",
        title: "Content responsibility",
        blocks: [
          {
            kind: "note",
            title: "You are responsible for the content you use",
            text: "Acme is a tool that helps you edit videos. You are fully responsible for having the rights to the content you submit, edit and publish. Acme takes no legal responsibility for any copyright issue arising from that content.",
          },
        ],
      },
      {
        id: "next",
        title: "Next steps",
        blocks: [
          { kind: "p", text: "New here? The Quick start walks you through your first run. Ready to keep going after your first week? Set up your own keys." },
          {
            kind: "links",
            items: [
              { label: "Quick start", href: "/docs/quick-start", primary: true },
              { label: "Set up your keys", href: "/docs/apify-token" },
            ],
          },
        ],
      },
    ],
    video: { label: "Watch: Acme in 2 minutes", length: "2:00" },
  },
  {
    slug: "quick-start",
    group: "overview",
    nav: "Quick start",
    title: "Quick start",
    lead: "Make your first short videos in a few minutes — no setup needed in your first week.",
    video: { label: "Watch: your first run", length: "1:30" },
    help: true,
    sections: [
      {
        id: "first-week",
        eyebrow: "FREE TO START",
        title: "Your first week",
        blocks: [
          {
            kind: "p",
            text: "Every new account gets 10 free videos that run on Acme's own keys, plus 50,000đ of free credit every week. Verify your account with Google or your phone number to unlock them.",
          },
        ],
      },
      {
        id: "first-videos",
        eyebrow: "STEP BY STEP",
        title: "Make your first videos",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Sign in and verify",
                text: "Sign in with Google or verify your phone number. This unlocks your free videos and weekly credit.",
                shot: "Screenshot: sign-in and verification",
              },
              {
                title: "Paste a Douyin link",
                text: "Paste a complete public Douyin video URL into the field on Home and press Enter.",
                shot: "Screenshot: pasting a link on Home",
              },
              {
                title: "Take the welcome tour",
                text: "The first time you open the home page, Acme walks you through each part: the link box, process settings (number of videos, length, voice-over, advanced), Acme’s keys or yours, and how you’re charged. Skip it any time; replay it with \"Replay the tour\" next to Process settings.",
              },
              {
                title: "Wait for your run",
                text: "Follow each step as it runs. You're only charged when a run finishes successfully — failed runs are free. To stop, click \"Cancel run\": cancelling before any AI step finishes costs nothing; on Acme’s keys, cancelling after an AI step has finished costs 1,500đ per finished AI step, except for 2 free cancels a week. The Cancel button always shows what you would lose.",
              },
              {
                title: "Download your videos",
                text: "Videos are kept for 7 days on the free plan, so download the ones you want to keep.",
                shot: "Screenshot: downloading finished videos",
              },
            ],
          },
        ],
      },
      {
        id: "after",
        eyebrow: "WHAT'S NEXT",
        title: "After your first week",
        blocks: [
          {
            kind: "p",
            text: "Keep creating with your weekly free credit, or connect your own Apify and Gemini keys to pay only the 5,000đ service fee per finished video.",
          },
          {
            kind: "links",
            items: [
              { label: "Set up your keys", href: "/docs/apify-token", primary: true },
              { label: "Credits & pricing", href: "/docs/credits-and-pricing" },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "apify-token",
    group: "setup",
    nav: "Get your Apify token",
    title: "Get your Apify token",
    lead: "Acme uses Apify to read the details of the Douyin video you submit. It costs only a fraction of a cent per run (about $0.004).",
    video: { label: "Watch: create your Apify token", length: "1:00" },
    help: true,
    sections: [
      {
        id: "why",
        eyebrow: "WHY APIFY",
        title: "Why Acme needs Apify",
        toc: "Why Apify",
        blocks: [
          {
            kind: "p",
            text: "Before Acme can edit a video, it needs the video file, its music and a few details such as its length. Apify fetches these for you each time you run a link.",
          },
        ],
      },
      {
        id: "create",
        eyebrow: "STEP BY STEP",
        title: "Create your token",
        blocks: [
          {
            kind: "steps",
            items: [
              { title: "Create an Apify account", text: "Sign up at console.apify.com with your email or Google account.", shot: "Screenshot: Apify sign-up page" },
              {
                title: "Open API & Integrations",
                text: "In Apify Console, go to Settings → API & Integrations.",
                shot: "Screenshot: Settings → API & Integrations in Apify Console",
              },
              {
                title: "Create a new token",
                text: "In the Personal API tokens section, select Create a new token. Give it a description such as “Acme”, then select Create.",
                shot: "Screenshot: the Create a new token dialog",
              },
              {
                title: "Copy the token right away",
                text: "Apify shows the token only once, right after you create it. Copy it and keep it somewhere safe until you add it to Acme.",
                shot: "Screenshot: the new token with the copy button highlighted",
              },
            ],
          },
        ],
      },
      {
        id: "safe",
        eyebrow: "SECURITY",
        title: "Keep it safe",
        blocks: [
          {
            kind: "note",
            title: "Treat your token like a password",
            text: "Never share your token in chats, emails or screenshots. If you think it has leaked, rotate it in Apify Console and paste the new token into Acme.",
          },
        ],
      },
      {
        id: "next",
        title: "Next step",
        blocks: [
          { kind: "p", text: "Got your Apify token? Next, get your Gemini API key." },
          { kind: "links", items: [{ label: "Next: Get your Gemini API key", href: "/docs/gemini-api-key", primary: true }] },
        ],
      },
    ],
  },
  {
    slug: "gemini-api-key",
    group: "setup",
    nav: "Get your Gemini API key",
    title: "Get your Gemini API key",
    lead: "Acme uses Google's Gemini to plan your videos, write the voiceover and read it aloud. You pay Google directly for what you use — about 1,000đ per video.",
    video: { label: "Watch: create your Gemini API key", length: "2:00" },
    help: true,
    sections: [
      {
        id: "create",
        eyebrow: "STEP BY STEP",
        title: "Create your key",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Open Google AI Studio",
                text: "Go to aistudio.google.com and sign in with your Google account. Accept the Terms of Service — new users get a default project automatically.",
                shot: "Screenshot: Google AI Studio home",
              },
              { title: "Open the API Keys page", text: "From the Dashboard in the left panel, open API Keys.", shot: "Screenshot: the API Keys page in AI Studio" },
              {
                title: "Create an API key",
                text: "Select Create API key for your project, then copy the new key.",
                shot: "Screenshot: the new API key with the copy button highlighted",
              },
            ],
          },
        ],
      },
      {
        id: "billing",
        eyebrow: "BILLING",
        title: "Set up billing",
        blocks: [
          {
            kind: "p",
            text: "Video runs need more than Gemini's free limits. Set up billing in AI Studio to move your project to Tier 1 — the upgrade usually takes effect right away.",
          },
          {
            kind: "steps",
            items: [
              { title: "Set up billing in AI Studio", text: "Link an active billing account to your project from AI Studio.", shot: "Screenshot: setting up billing in AI Studio" },
              { title: "Add a budget alert", text: "In Google Cloud console, add a billing alert so you're notified of unexpected spikes in usage or cost." },
            ],
          },
        ],
      },
      {
        id: "safe",
        eyebrow: "SECURITY",
        title: "Keep it safe",
        blocks: [
          {
            kind: "note",
            title: "Treat your key like a password",
            text: "Never share your Gemini API key in chats, emails or screenshots. If you think it has leaked, delete it in AI Studio, create a new one and paste it into Acme.",
          },
        ],
      },
      {
        id: "next",
        title: "Next step",
        blocks: [
          { kind: "p", text: "You now have both keys. Next, connect them to Acme." },
          { kind: "links", items: [{ label: "Next: Connect your keys", href: "/docs/connect-keys", primary: true }] },
        ],
      },
    ],
  },
  {
    slug: "connect-keys",
    group: "setup",
    nav: "Connect your keys",
    title: "Connect your keys",
    lead: "Paste your Apify token and Gemini API key into Acme once — every run then uses your own keys.",
    help: true,
    sections: [
      {
        id: "add",
        eyebrow: "STEP BY STEP",
        title: "Add your keys",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Open your profile",
                text: "Click your avatar in the top-right corner and choose Your profile.",
                shot: "Screenshot: the account menu with Your profile highlighted",
              },
              {
                title: "Paste your keys",
                text: "Paste your Apify token and Gemini API key into their fields, then save. Acme encrypts your keys and only ever shows their last 4 characters.",
                shot: "Screenshot: the API keys section of your profile",
              },
              { title: "Run a test video", text: "Go back to Home and run a short video to check that everything works." },
            ],
          },
        ],
      },
      {
        id: "changes",
        eyebrow: "BILLING",
        title: "What changes after you connect",
        toc: "What changes",
        blocks: [
          {
            kind: "note",
            title: "You only pay Acme the service fee",
            text: "With your own keys, you pay Apify and Google directly for what you use, and Acme charges only the 5,000đ service fee for each finished video. Failed runs are free.",
          },
        ],
      },
      {
        id: "next",
        title: "Next step",
        blocks: [
          { kind: "p", text: "See how credits, free weekly credit and top-up packages work." },
          {
            kind: "links",
            items: [
              { label: "Credits & pricing", href: "/docs/credits-and-pricing", primary: true },
              { label: "Back to Home", href: "/" },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "process-settings",
    group: "using",
    nav: "Process settings",
    title: "Process settings",
    lead: "Choose how many videos Acme makes, how long they are and how they sound. The defaults work for most videos.",
    help: true,
    sections: [
      {
        id: "basic",
        eyebrow: "01",
        title: "Basic",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Max videos", "How many videos to make at most. 0 lets Acme decide from the length of the original."],
              ["Min videos", "Acme tries again if it plans fewer videos than this."],
              ["Target duration", "How long each video should be, in seconds. 0 turns the target off and uses Min / Max only."],
              ["Use every scene", "Each scene of the original is used in at least one video."],
            ],
          },
        ],
      },
      {
        id: "voice",
        eyebrow: "02",
        title: "Voiceover",
        blocks: [
          {
            kind: "p",
            text: "Pick one or more voices — each video uses one of them in turn. Accent changes how the Vietnamese voiceover sounds, Rate sets the reading speed, and Max speed-up limits how much the voice can be sped up to fit a scene.",
          },
        ],
      },
      {
        id: "advanced",
        eyebrow: "03",
        title: "Advanced",
        blocks: [
          {
            kind: "p",
            text: "Advanced options control scene detection, how scenes are reused across videos, background music and how many times Gemini retries. A dot next to Advanced means you changed something there.",
          },
          {
            kind: "note",
            title: "Not sure? Keep the defaults",
            text: "Reset to defaults in the panel brings every setting back to the values that work best for most videos.",
          },
        ],
      },
    ],
  },
  {
    slug: "credits-and-pricing",
    group: "billing",
    nav: "Credits & pricing",
    title: "Credits & pricing",
    lead: "You pay 5,000đ per finished video with your own keys, or 7,000đ with Acme’s keys. Failed runs are always free.",
    help: true,
    sections: [
      {
        id: "charged",
        eyebrow: "BILLING",
        title: "How you're charged",
        blocks: [
          { kind: "p", text: "Acme takes the service fee from your credit only when a run finishes every step and produces videos." },
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Each finished video (your own keys)", "5,000đ service fee (you pay your AI cost separately)"],
              ["Each finished video (Acme’s keys)", "7,000đ — AI cost included, no setup"],
              ["A run fails", "Free"],
              ["You cancel before any AI step finishes, or the run uses your own keys", "Free"],
              [
                "You cancel a run on Acme’s keys after an AI step has finished",
                "1,500đ for each AI step finished when you cancel (3 AI steps: at most 4,500đ), except for 2 free cancels a week. The \"Cancel run\" button shows the amount first",
              ],
              ["You resume a failed run and it finishes", "Charged once"],
              ["You re-run a finished video, from the start or any step", "Charged as a new run"],
            ],
          },
        ],
      },
      {
        id: "free",
        eyebrow: "FREE PLAN",
        title: "Free every week",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["First week", "10 free videos on Acme's own keys — no setup needed"],
              ["Weekly free credit", "50,000đ every week (about 10 videos). Resets each week and doesn't stack"],
              ["Free cancels", "2 a week, reset every Monday (Vietnam time), don't stack. Only a cancel that would cost something uses one"],
              ["Free storage", "200MB. Each video is kept for 7 days. Need more? Buy a storage pack (from 15,000đ / 1GB / 30 days); videos finished while you have a pack are kept for 30 days."],
            ],
          },
        ],
      },
      {
        id: "topup",
        eyebrow: "TOP UP",
        title: "Top up",
        blocks: [
          { kind: "p", text: "Top up any amount from 20,000đ before you run. Credit never expires. Your first 100,000đ of top-ups gets 20% bonus credit." },
          {
            kind: "table",
            cols: 3,
            rows: [
              ["Any amount\nFrom 20,000đ", "Same as you pay", "—"],
              ["First top-up bonus\nYour first 100,000đ", "120,000đ", "+20% (up to 20,000đ), adds up across top-ups"],
            ],
          },
          { kind: "note", title: "Refunds", text: "Top-up credit can't be refunded yet." },
        ],
      },
      {
        id: "payment",
        eyebrow: "PAYMENT",
        title: "Payment methods",
        blocks: [
          { kind: "p", text: "Pay with VietQR or MoMo." },
          { kind: "chips", items: ["VietQR", "MoMo"] },
        ],
      },
    ],
  },
  {
    slug: "storage",
    group: "billing",
    nav: "Storage",
    title: "Storage",
    lead: "Finished videos are kept in your account for a limited time. Download the ones you want to keep.",
    help: true,
    sections: [
      {
        id: "plans",
        eyebrow: "STORAGE",
        title: "How long videos are kept",
        toc: "How long",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Free plan", "200MB. Each video is kept for 7 days after its run finishes."],
              ["Fling pack", "+1GB for 30 days, 15,000đ."],
              ["Going steady pack", "+3.5GB for 90 days, 39,000đ."],
              ["Committed pack", "+8GB for 180 days, 79,000đ."],
              ["Stacking", "Packs stack: their space adds up, and when one ends only its own space is removed. Packs don't renew automatically."],
              ["Video storage period", "Set when a video finishes: 30 days if you have a pack then, 7 days if not. A pack ending never deletes videos early; over the limit you just can't make new videos."],
            ],
          },
          { kind: "links", items: [{ label: "Add storage in Billing", href: "/billing", primary: true }] },
        ],
      },
      {
        id: "ending",
        eyebrow: "GOOD TO KNOW",
        title: "When a pack ends",
        blocks: [
          {
            kind: "p",
            text: "If you use more than 200MB when a pack ends, we remind you 3 days before and give you 7 more days to download or renew. After that, the oldest videos are deleted first.",
          },
        ],
      },
      {
        id: "cleanup",
        title: "Clean up a run",
        blocks: [
          {
            kind: "p",
            text: "On a run's Videos page, Clean up or delete… frees the working files of a run and keeps the final videos, or deletes the run permanently.",
          },
        ],
      },
    ],
  },
  {
    slug: "faq",
    group: "help",
    nav: "FAQ",
    title: "FAQ",
    lead: "Answers to the questions we hear most.",
    help: true,
    sections: [
      {
        id: "runs",
        eyebrow: "RUNS",
        title: "Runs",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Am I charged when a run fails?", a: "No. You're charged only when a run finishes every step and produces videos." },
              {
                q: "Am I charged when I cancel a run?",
                a: "Not if you cancel before any AI step (Plan short videos, Write voiceover, Record voiceover) finishes, or if the run uses your own keys. On Acme’s keys, cancelling after an AI step has finished costs 1,500đ per finished AI step, at most 4,500đ. You get 2 such cancels free every week (reset on Monday). The \"Cancel run\" button shows the amount first, or \"uses 1 free cancel · N/2 left\", and asks you to confirm first.",
              },
              { q: "Can I close the page while a run is going?", a: "Yes. The run keeps going on our servers. Open History any time to check on it." },
              {
                q: "A run stopped with an error. What now?",
                a: "Open the run and use Resume from step N. The steps that already finished are kept, so it picks up where it stopped.",
              },
            ],
          },
        ],
      },
      {
        id: "keys",
        eyebrow: "KEYS",
        title: "Keys",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Do I need my own keys?", a: "Not in your first week. After that, your own keys keep the price at 5,000đ per video; Acme's keys cost 7,000đ." },
              { q: "Are my keys safe?", a: "Keys are encrypted, and Acme only ever shows their last 4 characters." },
            ],
          },
        ],
      },
      {
        id: "credit",
        eyebrow: "CREDIT",
        title: "Credit",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Does credit expire?", a: "Top-up credit never expires. Weekly free credit resets every Monday and doesn't stack." },
              { q: "I transferred money but my credit didn't change.", a: "Credit usually arrives within a minute. If it hasn't after 30 minutes, contact us with your order code." },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "disclaimer",
    group: "help",
    nav: "Disclaimer",
    title: "Disclaimer",
    lead: "What Acme does, what it does not do, and your responsibility for every video you download and post. By creating an account, running, downloading or posting any video made with Acme, you confirm that you have read, understood and agreed to everything on this page.",
    sections: [
      {
        id: "content",
        eyebrow: "CONTENT",
        title: "Acme is the tool, you are the publisher",
        toc: "Content responsibility",
        blocks: [
          {
            kind: "p",
            text: "Acme is a tool that helps you edit videos. Acme does not pick source videos, does not review finished videos and does not post videos for you. Every Douyin video you paste, every process setting you choose, every video you download and every place you post it is your own decision.",
          },
          {
            kind: "p",
            text: "You are fully responsible for the usage rights and copyright of the content you add, edit and post, including images, sound, trademarks and products shown in the original video. Acme bears no legal responsibility for any copyright issue arising from that content.",
          },
        ],
      },
      {
        id: "overlap-warnings",
        eyebrow: "OVERLAP WARNINGS",
        title: "What Acme warns you about",
        toc: "Overlap warnings",
        blocks: [
          {
            kind: "p",
            text: "After each run, Acme measures the longest overlap of every finished video and compares it with two limits you set in Process settings (3 seconds each by default). A video over either limit is a violating video and is flagged on the run's Videos page.",
          },
          {
            kind: "table",
            cols: 3,
            rows: [
              ["Overlap", "What is measured", "How it is flagged"],
              [
                "Same as the original",
                "The longest run of consecutive scenes kept in the same order as in the original video. Compared with \"Maximum matching segment duration\".",
                "The seconds on the \"With the original video\" line turn red.",
              ],
              [
                "Shared with another video",
                "The longest run of identical scenes, in the same order, shared by this video and each other video of the same run. Compared with \"Maximum continuous overlapping segment\".",
                "The button of the overlapping video (Video 2, Video 3…) turns red.",
              ],
            ],
          },
          {
            kind: "note",
            title: "Warnings are an aid only",
            text: "The limits are set by you, not published by TikTok, Facebook, YouTube or any other platform. A video with no warning is not guaranteed safe, is not cleared for posting and may still be acted on by a platform. Acme does not measure, predict or vouch for any platform's duplicate-content detection.",
          },
        ],
      },
      {
        id: "first-warning",
        eyebrow: "FIRST TIME",
        title: "Your first warning: a required guide",
        toc: "First warning",
        blocks: [
          {
            kind: "p",
            text: "The first time your account meets each kind of warning above, Acme shows a guided popover pointing at the red mark, explaining which limit the video breaks and by how many seconds. While the guide is open the whole page is locked: you cannot close it with Esc, cannot click outside it and cannot do anything else until you press the step's button (\"Next\", \"I understand\", \"Later\" or \"Send feedback\").",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-first.png",
            alt: "Required guide pointing at the red seconds on the Videos page",
            caption: "Step 1 of the guide (Vietnamese interface): the seconds over the limit are highlighted, the rest of the page is locked.",
            marks: ["Required guide: Esc and clicking outside do not close it.", "Red seconds: the passage kept from the original video is longer than your limit.", "The step's button: pressing it confirms you have read and understood that step."],
          },
          {
            kind: "p",
            text: "The last step of the guide points at the \"Something wrong with this video?\" line so you can send feedback about the warning, for example when the limit seems wrong. It has two buttons: \"Send feedback\" opens the form right away, \"Later\" closes the guide. Either one confirms that you received every warning in the guide. Sending feedback does not remove the red marks, does not change your limits and does not shift responsibility for posting to Acme.",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-feedback-step.png",
            alt: "Last step of the guide pointing at the feedback line",
            caption: "New last step: points at where you send feedback about the overlap warning.",
            marks: ["The red-bordered \"Something wrong with this video?\" line, under every video over a limit.", "\"Later\": closes the guide and still counts as confirming the warning.", "\"Send feedback\": opens the form with \"The overlap limit seems wrong\" picked."],
          },
          {
            kind: "p",
            text: "By pressing any step's button (\"Next\", \"I understand\", \"Later\" or \"Send feedback\"), you confirm that you have received the warning, read all of it, and understood which video breaks which limit and the risk of posting it. Acme records this confirmation on your account and never shows that guide again, on any device.",
          },
          {
            kind: "p",
            text: "Receiving, reading, understanding, remembering and acting on the warning is your responsibility. Clicking through the guide without reading it, reading it without understanding it, forgetting it, or letting someone else confirm it on your account all count as having received and understood the warning.",
          },
          {
            kind: "note",
            title: "Leaving while the guide is open",
            text: "If you close the tab, quit the browser, reload the page, go to another page, shut down your device or lose your connection while the guide is open, whether on purpose or by accident, Acme treats you as having received, understood and agreed to every warning in that guide, including steps you have not reached, whether or not you read them. The guide may show again the next time you open the Videos page until you confirm it, but that is only a reminder and does not delay the moment you are treated as having received the warning. Acme bears no legal responsibility for anything arising from leaving the page while the guide is open.",
          },
        ],
      },
      {
        id: "later-warnings",
        eyebrow: "AFTER THAT",
        title: "After that: red marks only",
        toc: "Later warnings",
        blocks: [
          {
            kind: "p",
            text: "Once you have confirmed a guide, Acme does not show it again for that kind of warning. From then on, violating videos are flagged only in red, on the seconds or on the overlapping video's button. That red mark is a complete warning, with the same weight as the guide you confirmed the first time.",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-later.png",
            alt: "Videos page on later runs: red marks only",
            caption: "After that: no guide, only these four red marks (Vietnamese interface).",
            marks: ["Red dot on the thumbnail: this video is over a limit.", "Red seconds on the \"With the original video\" line.", "Red video button on the \"With other videos\" line.", "Number of videos: videos over a limit, counted in red."],
          },
          {
            kind: "p",
            text: "Acme sends no email, message or reminder, does not stop you downloading and does not stop you posting a violating video. Checking each video's warnings before downloading and posting is your responsibility, on every run.",
          },
        ],
      },
      {
        id: "feedback",
        eyebrow: "REPORTING & FEEDBACK",
        title: "When a run has a problem: reporting and feedback",
        toc: "Reporting & feedback",
        blocks: [
          {
            kind: "p",
            text: "Besides overlap warnings, Acme shows a one-time guide in two situations caused on Acme's side: a run stopped by a system error, and a planned video that has no finished file. These guides are not warnings about your video's content; they only show you where to report the problem. They also lock the page until you press each step's button, and each account sees them once.",
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-guide.png",
            alt: "Guide pointing at the failed step of a run",
            caption: "System error, step 1 (Vietnamese interface): points at the failed step in the workflow.",
            marks: ["The failed step (red border, with the error code).", "One-time guide: reminds you that you can report the problem to Acme."],
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-cta.png",
            alt: "Step 2 pointing at the report button in the banner",
            caption: "Step 2: the \"Report this to us\" button always stays in the error banner, also after the guide closes.",
            marks: ["Report button in the banner (also a link in the step's error box).", "\"Send feedback\" opens the form; \"Later\" only closes the guide."],
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-form.png",
            alt: "Run error report form",
            caption: "Report form: the failed step and error code are attached automatically.",
            marks: ["No need to copy the failed step or the error code.", "Pre-picked option; you can unpick it.", "Let Acme contact you: only if you tick it."],
          },
          {
            kind: "p",
            text: "Errors caused by your own key, link or settings (for example your key being refused when running on your own keys) have no guide: the error message already says how to fix it, and the report button is still there as a secondary button.",
          },
          {
            kind: "figure",
            src: "/guide-shots/missing-guide.png",
            alt: "Guide pointing at a video with no file",
            caption: "Missing file, step 1 (Vietnamese interface): the page jumps to the missing video and the guide explains why.",
            marks: ["One-time guide: this is a problem on Acme's side and has been logged.", "The missing video shows a \"?\" in the list."],
          },
          {
            kind: "figure",
            src: "/guide-shots/missing-banner.png",
            alt: "Banner about a missing video file on the Videos page",
            caption: "Missing final file: a banner at the top warns you, and the missing video shows a \"?\".",
            marks: ["How many videos have no file; the incident is logged automatically.", "Takes you to the missing video and its feedback form.", "A missing video cannot be watched or downloaded."],
          },
          {
            kind: "figure",
            src: "/guide-shots/success-rating.png",
            alt: "Rating card after watching a successful run's video",
            caption: "Successful run without warnings: the rating card only appears after you watch or download a video.",
            marks: ["One tap to rate; for 1–3 stars Acme asks what was not right.", "\"Later\": not asked again for this run."],
          },
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Sent with your feedback", "Never sent with it"],
              ["Run number, video number, failed step, error code, run status, key type (Acme's / yours), where you opened the form", "Video content, voice-over, API keys, passwords or any payment details"],
            ],
          },
          {
            kind: "figure",
            src: "/guide-shots/feedback-reply.png",
            alt: "Sent feedback with Acme's status and reply",
            caption: "Once handled, Acme can leave a note right under your feedback.",
            marks: ["Status: seen / resolved by Acme.", "Acme's reply to you."],
          },
          {
            kind: "note",
            title: "Feedback is not a complaint or a claim",
            text: "Sending feedback, ratings or reports is voluntary. Acme reads all feedback and may reply right under it, but does not promise a reply time or a particular outcome. Failed runs are not charged, as set out in Credits & pricing; any other refund is at Acme's discretion. Sending feedback does not change your responsibility for the videos you download and post, and does not replace checking every video yourself before posting.",
          },
        ],
      },
      {
        id: "no-liability",
        eyebrow: "NO LIABILITY",
        title: "What Acme is not responsible for",
        toc: "Scope",
        blocks: [
          {
            kind: "p",
            text: "Acme bears no legal responsibility and pays no compensation for any consequence of posting a video that was flagged, whether the first time (with the required guide) or later (red marks only), in all of the following cases:",
          },
          {
            kind: "steps",
            items: [
              { title: "Missing the warning", text: "You did not open the Videos page, did not notice the red mark, or clicked through the guide without reading it." },
              { title: "Posting anyway", text: "You received the warning and knew the video breaks a limit, but still posted, reposted or shared it." },
              { title: "Raising the limits", text: "You set a limit above the default, set it to 0 (no limit), or reran with other settings so the video is no longer red." },
              { title: "Editing after download", text: "You cut, joined or edited the video with another tool after downloading it from Acme." },
            ],
          },
          {
            kind: "p",
            text: "These consequences include, but are not limited to: videos removed, hidden, limited in reach or marked as unoriginal content; a TikTok account, or an account on any platform, warned, given a copyright strike, demonetised, losing live or shop features, suspended, permanently banned or deleted; lost views, followers, revenue, affiliate commission or orders; complaints, compensation claims or lawsuits from the owner of the original content, a brand or any third party; and every related cost, fine or legal fee.",
          },
          {
            kind: "note",
            title: "Example",
            text: "Video 1 keeps a 4.25 s passage of the original video and the limit is 3 s. The first time, Acme shows the required guide and you press \"I understand\". On later runs, similar videos only have red seconds. If you still post those videos to TikTok and your TikTok account is banned for reposting duplicate content, the whole loss is yours. Acme bears no legal responsibility, pays no compensation and does not deal with TikTok on your behalf.",
          },
        ],
      },
      {
        id: "your-duties",
        eyebrow: "BEFORE YOU POST",
        title: "What you must do before posting",
        toc: "Before you post",
        blocks: [
          {
            kind: "steps",
            items: [
              { title: "Open the run's Videos page", text: "Check every video, not just the first. Each video has its own warnings. A video with a \"?\" has no file: only post videos you were able to watch." },
              { title: "Check \"Longest overlap\"", text: "Do not post a video with red seconds on the \"With the original video\" line or a red video button on the \"With other videos\" line." },
              { title: "Check the AI-written voice-over", text: "Compare figures, prices and product names with the real information before posting." },
              { title: "Read the platform's rules", text: "Learn and follow the rules on unoriginal content, reposting and copyright of the platform you post to. These rules can change at any time without notice to Acme." },
            ],
          },
        ],
      },
    ],
  },
];
