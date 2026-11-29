import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

// ⬇️ BotFather က ရတဲ့ token အသစ်ကို ' ' ကြားမှာ ထည့်ပါ (repo က Private ဖြစ်ရပါမယ်)
const BOT_TOKEN = '9139524655:AAGRnHsv5DKmR5JIqBjQUsZZYvDiROJqyNI';

const CHAT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const FONT_URL = 'https://cdn.jsdelivr.net/gh/googlefonts/noto-fonts@main/hinted/ttf/NotoSansMyanmar/NotoSansMyanmar-Regular.ttf';
const DEFAULT_SETTINGS = { lang: 'my', role: 'helpful AI assistant' };

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('OK');

    let chatId = null;
    try {
      console.log('env check', {
        token: /^\d+:[\w-]+$/.test(getToken(env)),
        kv: !!env.CHAT_HISTORY,
        ai: !!env.AI
      });

      const update = await request.json();

      if (update.callback_query) {
        await handleCallback(update.callback_query, env);
      } else if (update.message) {
        chatId = update.message.chat.id;
        await handleMessage(update.message, env);
      }
    } catch (error) {
      console.error('Worker error:', error?.stack || String(error));
      if (chatId !== null) {
        try {
          await sendMessage(env, chatId, '⚠️ အမှားတစ်ခု ဖြစ်သွားပါတယ်။ ခဏနေပြီး ထပ်စမ်းကြည့်ပါ။');
        } catch (sendError) {
          console.error(sendError);
        }
      }
    }
    // Telegram က တူညီတဲ့ update ကို ထပ်ခါထပ်ခါ မပို့အောင် 200 ပြန်ပါ
    return new Response('OK');
  }
};

async function getSettings(env, chatId) {
  const raw = await env.CHAT_HISTORY.get('settings_' + chatId);
  return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
}

async function handleCallback(cb, env) {
  if (cb.data !== 'lang_my' && cb.data !== 'lang_en') return;

  const chatId = cb.message.chat.id;
  const settings = await getSettings(env, chatId);
  settings.lang = cb.data === 'lang_my' ? 'my' : 'en';
  await env.CHAT_HISTORY.put('settings_' + chatId, JSON.stringify(settings));

  const isMy = settings.lang === 'my';
  await tgJson(env, 'answerCallbackQuery', {
    callback_query_id: cb.id,
    text: isMy ? 'မြန်မာဘာသာ ရွေးချယ်ပြီးပါပြီ။' : 'English selected.'
  });
  await sendMessage(env, chatId, isMy ? '✅ မြန်မာဘာသာစကားကို ရွေးချယ်ပြီးပါပြီ။' : '✅ English language selected.');
}

async function handleMessage(message, env) {
  const chatId = message.chat.id;
  const text = (message.text || '').trim();

  if (text === '/start') {
    const keyboard = {
      keyboard: [
        [{ text: '💬 New chat' }, { text: '🖼️ Photo Styles' }],
        [{ text: '📄 PDF ထုတ်ရန်' }, { text: '⚡ Quick actions' }],
        [{ text: '📁 Chat history' }, { text: '🌐 Language / ဘာသာစကား' }]
      ],
      resize_keyboard: true,
      is_persistent: true
    };
    return sendMessage(env, chatId, 'မင်္ဂလာပါ! အောက်က ခလုတ်တွေကို နှိပ်ပြီး အသုံးပြုနိုင်ပါတယ်။', keyboard);
  }

  if (text === '🌐 Language / ဘာသာစကား' || text === '/lng') {
    return sendMessage(env, chatId, 'ဘာသာစကား ရွေးချယ်ပါ / Please select language:', {
      inline_keyboard: [[
        { text: '🇲🇲 မြန်မာ', callback_data: 'lang_my' },
        { text: '🇬🇧 English', callback_data: 'lang_en' }
      ]]
    });
  }

  if (text === '💬 New chat' || text === '/new') {
    await env.CHAT_HISTORY.delete(String(chatId));
    return sendMessage(env, chatId, 'မှတ်ဉာဏ်အသစ် စတင်ပါပြီ။');
  }

  if (text === '🖼️ Photo Styles') {
    return sendMessage(env, chatId, 'ပုံထုတ်ချင်တဲ့ အကြောင်းအရာကို ရိုက်ပါ (ဥပမာ - /img cute cat)');
  }

  if (text === '📄 PDF ထုတ်ရန်') {
    return sendMessage(env, chatId, 'PDF ခေါင်းစဉ်ကို ရိုက်ပါ (ဥပမာ - /pdf မြန်မာ့သမိုင်း)');
  }

  if (text === '⚡ Quick actions' || text === '/help') {
    return sendMessage(env, chatId, '📖 အသုံးပြုနည်း\n• /img [စာသား] - ပုံထုတ်ရန်\n• /pdf [ခေါင်းစဉ်] - PDF ထုတ်ရန်\n• /new - စကားဝိုင်းအသစ်\n• /lng - ဘာသာစကား ရွေးရန်');
  }

  if (text === '📁 Chat history') {
    const history = await getHistory(env, chatId);
    return sendMessage(env, chatId, 'သိမ်းထားတဲ့ စာ ' + history.length + ' စောင် ရှိပါတယ်။');
  }

  if (/^\/img(@\w+)?(\s|$)/i.test(text)) {
    return handleImage(env, chatId, text.replace(/^\/img(@\w+)?/i, '').trim());
  }

  if (/^\/pdf(@\w+)?(\s|$)/i.test(text)) {
    return handlePdf(env, chatId, text.replace(/^\/pdf(@\w+)?/i, '').trim());
  }

  if (message.photo) return handlePhoto(env, message);

  // Sticker, voice စတဲ့ စာမပါတာတွေကို ကျော်ပါ
  if (!text) return;

  await tgJson(env, 'sendChatAction', { chat_id: chatId, action: 'typing' });  
  return handleChat(env, chatId, text);
}

async function getHistory(env, chatId) {
  const raw = await env.CHAT_HISTORY.get(String(chatId));
  const history = raw ? JSON.parse(raw) : [];
  return history.filter(m => m.role !== 'system' && m.content);
}

async function handleChat(env, chatId, text) {
  const settings = await getSettings(env, chatId);
  const isMyanmar = settings.lang === 'my' || /[\u1000-\u109F]/.test(text);
  const sysPrompt = 'You are a ' + settings.role + '. Reply in ' + (isMyanmar ? 'Burmese' : 'English') + '.';

  const history = await getHistory(env, chatId);
  history.push({ role: 'user', content: text });
  const recent = history.slice(-11);

  const result = await env.AI.run(CHAT_MODEL, {
    messages: [{ role: 'system', content: sysPrompt }, ...recent],
    max_tokens: 1024
  });
  const reply = result.response;
  if (!reply) throw new Error('Empty AI response: ' + JSON.stringify(result));

  recent.push({ role: 'assistant', content: reply });
  await env.CHAT_HISTORY.put(String(chatId), JSON.stringify(recent));
  await sendMessage(env, chatId, reply);
}

async function handleImage(env, chatId, input) {
  const prompt = input || 'a beautiful landscape';
  const result = await env.AI.run(IMAGE_MODEL, { prompt });
  const bytes = Uint8Array.from(atob(result.image), c => c.charCodeAt(0));
  await sendPhoto(env, chatId, new Blob([bytes], { type: 'image/jpeg' }), 'ဒီမှာ သင့်ပုံပါ: ' + prompt);
}

async function handlePhoto(env, message) {
  const chatId = message.chat.id;
  const photo = message.photo[message.photo.length - 1];

  const fileRes = await tgJson(env, 'getFile', { file_id: photo.file_id });
  const fileData = await fileRes.json();
  if (!fileData.ok) throw new Error('getFile failed');

  const token = getToken(env);
  const download = await fetch(`https://api.telegram.org/file/bot${token}/${fileData.result.file_path}`);
  if (!download.ok) throw new Error('Photo download failed: ' + download.status);
  const imageBuffer = await download.arrayBuffer();

  const result = await env.AI.run(VISION_MODEL, {
    image: [...new Uint8Array(imageBuffer)],
    prompt: message.caption || 'Describe this image.',
    max_tokens: 512
  });
  await sendMessage(env, chatId, result.response || 'ပုံကို ဖတ်လို့ မရပါဘူး။');
}

async function handlePdf(env, chatId, input) {
  const topic = input || 'General Information';
  const result = await env.AI.run(CHAT_MODEL, {
    messages: [{ role: 'user', content: 'Write a summary about: ' + topic + ' in Burmese. Use plain text without Markdown.' }],
    max_tokens: 1500
  });
  if (!result.response) throw new Error('Empty AI response for PDF');

  const fontRes = await fetch(FONT_URL);
  if (!fontRes.ok) throw new Error('Font download failed: ' + fontRes.status);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const font = await pdfDoc.embedFont(await fontRes.arrayBuffer());

  let page = pdfDoc.addPage([595, 842]);
  let y = 800;
  for (const paragraph of result.response.split('\n')) {
    for (const line of wrapText(paragraph, 495, 12, font)) {
      if (y < 50) {
        page = pdfDoc.addPage([595, 842]);
        y = 800;
      }
      page.drawText(line, { x: 50, y, size: 12, font });
      y -= 22;
    }
    y -= 10;
  }

  const blob = new Blob([await pdfDoc.save()], { type: 'application/pdf' });
  await sendDocument(env, chatId, blob, 'document.pdf', 'ဒီမှာ ' + topic + ' PDF ပါ။');
}

// မြန်မာစာမှာ space နည်းလို့ စာလုံးအစု (grapheme) အလိုက် စာကြောင်းခွဲပါတယ်
function wrapText(text, maxWidth, fontSize, font) {
  const segmenter = new Intl.Segmenter('my', { granularity: 'grapheme' });
  const lines = [];
  let line = '';
  for (const { segment } of segmenter.segment(text.replace(/[\r\t]/g, ' '))) {
    if (line && font.widthOfTextAtSize(line + segment, fontSize) > maxWidth) {
      const space = line.lastIndexOf(' ');
      if (space > 0) {
        lines.push(line.slice(0, space));
        line = line.slice(space + 1) + segment;
      } else {
        lines.push(line);
        line = segment;
      }
    } else {
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function getToken(env) {
  // ကုဒ်ထဲမှာ မထည့်ရသေးရင် Cloudflare Secret ကို သုံးပါမယ်
  const token = BOT_TOKEN === 'PASTE_NEW_TOKEN_HERE' ? env.TELEGRAM_BOT_TOKEN : BOT_TOKEN;
  return (token || '').trim();
}

async function tg(env, method, options) {
  const res = await fetch(`https://api.telegram.org/bot${getToken(env)}/${method}`, {
    method: 'POST',
    ...options
  });
  if (res.ok) {
    console.log('Telegram OK:', method);
  } else {
    console.error('Telegram error:', method, res.status, await res.clone().text());
  }
  return res;
}

function tgJson(env, method, body) {
  return tg(env, method, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

// Telegram ရဲ့ စာအရှည် ကန့်သတ်ချက်ကြောင့် ရှည်တဲ့စာကို ခွဲပို့ပါတယ်
async function sendMessage(env, chatId, text, replyMarkup = null) {
  const chars = Array.from(String(text));
  for (let i = 0; i < chars.length; i += 2000) {
    const body = { chat_id: chatId, text: chars.slice(i, i + 2000).join('') };
    if (replyMarkup && i + 2000 >= chars.length) body.reply_markup = replyMarkup;
    await tgJson(env, 'sendMessage', body);
  }
}

function sendPhoto(env, chatId, blob, caption) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('photo', blob, 'image.jpg');
  form.append('caption', caption.slice(0, 1000));
  return tg(env, 'sendPhoto', { body: form });
}

function sendDocument(env, chatId, blob, filename, caption) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('document', blob, filename);
  form.append('caption', caption.slice(0, 1000));
  return tg(env, 'sendDocument', { body: form });
}
