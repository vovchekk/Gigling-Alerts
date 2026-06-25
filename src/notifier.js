import { mainReplyKeyboard } from './messages.js';

export async function notifyChats(bot, chats, text) {
  const results = await Promise.allSettled(
    chats.map(({ chatId }) => bot.telegram.sendMessage(chatId, text, {
      disable_web_page_preview: false,
      reply_markup: mainReplyKeyboard()
    }))
  );
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`[telegram] failed to notify ${chats[index]?.chatId}:`, result.reason?.message || result.reason);
    }
  });
  return results;
}
