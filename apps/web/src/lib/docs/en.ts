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
              { title: "Wait for your run", text: "Follow each step as it runs. You're only charged when a run finishes successfully — failed runs are free." },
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
              ["A run fails or is cancelled", "Free"],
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
];
