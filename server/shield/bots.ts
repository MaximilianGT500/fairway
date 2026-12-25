export type BotKind = 'training' | 'ai' | 'scraper' | 'preview' | 'tool'

const words = (text: string) => text.split('\n').flatMap((line) => line.split(',').flatMap((word) => word.trim() || []))

export const BOTS: Record<BotKind, string[]> = {
  training: words(`
    GPTBot, ClaudeBot, anthropic-ai, CCBot, Bytespider, TikTokSpider, DoubaoBot, Amazonbot, meta-externalagent, FacebookBot,
    GoogleOther, cohere-ai, cohere-training-data-crawler, MistralAI-Training, DeepSeekBot, QwenBot, KimiBot, MoonshotBot,
    ChatGLM-Spider, PanguBot, YiBot, ERNIEBot, Hunyuan, xAI-Grok, AI2Bot, Diffbot, ImagesiftBot, img2dataset, LAIONDownloader,
    laion-huggingface-processor, omgili, Webzio-Extended, Timpibot, Kangaroo, ICC-Crawler, FriendlyCrawler, Cotoyogi,
    SBIntuitionsBot, YandexAdditional, VelenPublicWebCrawler, ISSCyberRiskCrawler, Factset_spyderbot, Panscient,
    Sidetrade, Brightbot, MyCentralAIScraperBot`),
  ai: words(`
    OAI-SearchBot, ChatGPT-User, ChatGPT-Agent, OAI-AdsBot, Claude-SearchBot, Claude-User, Claude-Web, Claude-Agent, Claude-Code,
    PerplexityBot, Perplexity-User, MistralAI-User, MistralAI-Index, meta-externalfetcher, meta-webindexer, Amzn-SearchBot, Amzn-User,
    amazon-kendra, amazon-QBusiness, bedrockbot, AmazonBuyForMe, NovaAct, DuckAssistBot, Google-CloudVertexBot, Google-Agent,
    GoogleAgent-Mariner, GoogleAgent-URLContext, Google-NotebookLM, Google-GeminiNotebook, Gemini-Deep-Research, Google-Gemini-CLI,
    AzureAI-SearchBot, Applebot-Extended, YouBot, PhindBot, Andibot, iAskBot, iaskspider, ExaBot, ExaSearchBot, ExaUser, TavilyBot,
    LinkupBot, FirecrawlAgent, Crawl4AI, Crawlspace, Cloudflare-AutoRAG, Kimi-SearchBot, Kimi-User, Kimi-Agent, GrokBot, GrokApp,
    DiffBot-User, kagi-fetcher, LinerBot, Liner-User, Manus-User, MiniMaxAgent, Devin, PetalBot, TongyiBot, YiyanBot, ElevenlabsBot,
    atlassian-bot, Mozilla-Tabstack, ShapBot, QueritBot, Querit-SearchBot, KeenableBot, SofyaBot, AddSearchBot, wpbot`),
  scraper: words(`
    AhrefsBot, AhrefsSiteAudit, SemrushBot, SiteAuditBot, MJ12bot, DotBot, rogerbot, DataForSeoBot, BLEXBot, serpstatbot, SEOkicks,
    SeekportBot, Barkrowler, MegaIndex, linkdexbot, LinkpadBot, SEOlyt, Screaming, Sistrix, XoviBot, ZoominfoBot, Scrapy,
    HTTrack, WebCopier, WebZIP, TurnitinBot, Awario, aiHitBot, netEstate, magpie-crawler, Mail.RU_Bot, DomainStatsBot,
    domaincrawler, Censys, CensysInspect, zgrab, masscan, Expanse, InternetMeasurement, Nmap, l9explore, ApifyBot,
    ApifyWebsiteContentCrawler, EchoboxBot`),
  preview: words(`
    facebookexternalhit, WhatsApp, TelegramBot, Discordbot, Slackbot, Twitterbot, LinkedInBot, Pinterestbot, redditbot, SkypeUriPreview,
    Mastodon, Iframely, Embedly, DuckDuckBot, UptimeRobot, Uptime-Kuma, Pingdom, StatusCake, updown.io, HetrixTools,
    Feedly, FreshRSS, Miniflux, NewsBlur, Inoreader, Feedbin, ia_archiver, archive.org_bot, W3C_Validator`),
  tool: words(`
    curl/, Wget/, python-requests, Python-urllib, python-httpx, aiohttp, Go-http-client, Java/, Apache-HttpClient, libwww-perl, LWP::,
    GuzzleHttp, node-fetch, axios/, undici, HTTPie, PostmanRuntime, insomnia/, HeadlessChrome, PhantomJS, Puppeteer, Playwright,
    Selenium, Lightpanda, SlimerJS, colly, fasthttp, reqwest, Faraday, Typhoeus, mechanize, ruby, PHP/`),
}

export interface Engine {
  name: string
  title: string
  agents: string[]
  homes: string[]
}

export const ENGINES: Engine[] = [
  {
    name: 'google',
    title: 'Google',
    agents: ['Googlebot', 'Storebot-Google', 'AdsBot-Google', 'Mediapartners-Google', 'Google-InspectionTool'],
    homes: ['googlebot.com', 'google.com', 'googleusercontent.com'],
  },
  { name: 'bing', title: 'Bing', agents: ['bingbot', 'adidxbot', 'BingPreview', 'msnbot'], homes: ['search.msn.com'] },
  { name: 'apple', title: 'Apple', agents: ['Applebot'], homes: ['applebot.apple.com'] },
  {
    name: 'yandex',
    title: 'Yandex',
    agents: ['YandexBot', 'YandexImages', 'YandexMobileBot'],
    homes: ['yandex.ru', 'yandex.net', 'yandex.com'],
  },
  { name: 'baidu', title: 'Baidu', agents: ['Baiduspider'], homes: ['baidu.com', 'baidu.jp'] },
  { name: 'seznam', title: 'Seznam', agents: ['SeznamBot'], homes: ['seznam.cz'] },
]

export function botMap(own: string[]): Map<string, string> {
  const map = new Map<string, string>()
  const add = (names: string[], kind: string) => {
    for (const name of names) if (!map.has(name.toLowerCase())) map.set(name.toLowerCase(), kind)
  }
  add(own, 'scraper')
  for (const kind of ['training', 'ai'] as const) add(BOTS[kind], kind)
  for (const { name, agents } of ENGINES) add(agents, `search.${name}`)
  for (const kind of ['scraper', 'preview', 'tool'] as const) add(BOTS[kind], kind)
  return map
}

export function robotsText(kinds: ('training' | 'ai')[]): string {
  const names = kinds.flatMap((kind) => BOTS[kind])
  const tokens = [...new Set([...names, 'Google-Extended', 'Applebot-Extended'])]
  return `${tokens.map((name) => `User-agent: ${name}`).join('\n')}\nDisallow: /\n\nUser-agent: *\nAllow: /\n`
}
