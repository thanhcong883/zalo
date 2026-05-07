module.exports = (zaloService, messageStore, configStore) => {
  return {
    sendMessage: async (req, res) => {
      const { text, threadId, type, attachments, quoteMsgId } = req.body;
      try {
        let quote = undefined;
        if (quoteMsgId) {
          const rawMessages = messageStore.getAll();
          const targetMsg = rawMessages.find(m => m.data && m.data.msgId === quoteMsgId);
          if (!targetMsg) {
            return res.status(404).json({ error: 'Quote message not found' });
          }
          const msgData = targetMsg.data;
          quote = {
            content: msgData.content,
            msgType: msgData.msgType,
            propertyExt: msgData.propertyExt,
            uidFrom: msgData.uidFrom,
            msgId: msgData.msgId,
            cliMsgId: msgData.cliMsgId,
            ts: msgData.ts,
            ttl: msgData.ttl
          };
        }
        const result = await zaloService.sendMessage(text, threadId, type, attachments, quote);
        res.json(result);
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    },

    getGroups: async (req, res) => {
      try {
        const result = await zaloService.getGroups();
        res.json(result);
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    },

    getMessages: async (req, res) => {
      const rawMessages = messageStore.getAll();
      const formatted = rawMessages.map(msg => {
        const data = msg.data || {};
        return {
          msgId: data.msgId,
          from: data.dName || data.uidFrom || (msg.isSelf ? 'Me' : 'Unknown'),
          time: parseInt(data.ts || Date.now(), 10),
          text: typeof data.content === 'string' ? data.content : JSON.stringify(data.content || ''),
          isGroup: msg.type === 1,
          threadId: msg.threadId,
          isSelf: msg.isSelf
        };
      });
      res.json(formatted);
    },

    getWebhookConfig: (req, res) => {
      res.json({
        webhookUrl: configStore.getWebhookUrl(),
        secretToken: configStore.getSecretToken()
      });
    },

    updateWebhookConfig: (req, res) => {
      const { webhookUrl, secretToken } = req.body;

      if (secretToken && secretToken.length < 8) {
        return res.status(400).json({ error: 'Secret token must be at least 8 characters long' });
      }

      if (webhookUrl !== undefined) {
        configStore.setWebhookUrl(webhookUrl);
      }

      if (secretToken !== undefined) {
        configStore.setSecretToken(secretToken);
      }

      res.json({
        success: true,
        webhookUrl: configStore.getWebhookUrl(),
        secretToken: configStore.getSecretToken()
      });
    }
  };
};
