module.exports = (accountId, zaloService, messageStore, configStore, onFailure) => {
  // In-memory cache of thread titles (group names or the other party's display name)
  // so we don't refetch from Zalo on every incoming message.
  const threadTitleCache = {};

  async function resolveTitle(threadId, isGroup, isSelf, msgData) {
    if (!threadId) return null;
    if (threadTitleCache[threadId]) return threadTitleCache[threadId];

    try {
      if (isGroup) {
        // Prefer the on-disk cache (populated by getGroups()) before hitting the API.
        if (typeof zaloService.getGroupInfoFromCache === 'function') {
          const cached = zaloService.getGroupInfoFromCache(threadId);
          if (cached && cached.name) {
            threadTitleCache[threadId] = cached.name;
            return cached.name;
          }
        }

        const info = await zaloService.client.getGroupInfo(threadId);
        const groupInfo = info && info.gridInfoMap && info.gridInfoMap[threadId];
        if (groupInfo && groupInfo.name) {
          threadTitleCache[threadId] = groupInfo.name;
          return groupInfo.name;
        }
      } else {
        // Private chat: title is the remote party's display name.
        if (!isSelf && msgData && msgData.dName) {
          threadTitleCache[threadId] = msgData.dName;
          return msgData.dName;
        }

        const remoteUid = isSelf ? (msgData && msgData.idTo) : (msgData && msgData.uidFrom);
        if (remoteUid) {
          const info = await zaloService.client.getUserInfo(remoteUid);
          const profile =
            (info && info.changed_profiles && info.changed_profiles[remoteUid]) ||
            (info && info.unchanged_profiles && info.unchanged_profiles[remoteUid]);
          const name =
            (profile && (profile.displayName || profile.zaloName || profile.userName)) || null;
          if (name) {
            threadTitleCache[threadId] = name;
            return name;
          }
        }
      }
    } catch (e) {
      console.error(`Failed to resolve title for threadId=${threadId} (isGroup=${isGroup}):`, e.message);
    }
    return null;
  }

  if (zaloService.client && zaloService.client.listener) {
    zaloService.isListening = false;

    zaloService.client.listener.on("connected", () => {
      console.log(`Zalo listener connected for ${accountId}`);
      zaloService.isListening = true;
    });

    zaloService.client.listener.on("closed", () => {
      console.log(`Zalo listener closed for ${accountId}`);
      zaloService.isListening = false;
      if (typeof onFailure === 'function') onFailure();
    });

    zaloService.client.listener.on("disconnected", () => {
      console.log(`Zalo listener disconnected for ${accountId}`);
      zaloService.isListening = false;
      if (typeof onFailure === 'function') onFailure();
    });

    zaloService.client.listener.on("error", (err) => {
      console.error(`Zalo listener error for ${accountId}:`, err.message);
      zaloService.isListening = false;
      if (typeof onFailure === 'function') onFailure();
    });

    zaloService.client.listener.on("message", async (msg) => {
      console.log(`Incoming [${accountId}]:`, msg);
      messageStore.save(msg);

      const webhookUrl = configStore.getWebhookUrl();
      if (webhookUrl) {
        try {
          const data = msg.data || {};
          const isGroup = msg.type === 1;
          const title = await resolveTitle(msg.threadId, isGroup, msg.isSelf, data);

          const formatted = {
            accountId: accountId,
            title: title,
            from: data.dName || data.uidFrom || (msg.isSelf ? 'Me' : 'Unknown'),
            time: parseInt(data.ts || Date.now(), 10),
            text: typeof data.content === 'string' ? data.content : JSON.stringify(data.content || ''),
            isGroup,
            threadId: msg.threadId,
            isSelf: msg.isSelf,
            raw: msg
          };

          const secretToken = configStore.getSecretToken();
          const headers = { 'Content-Type': 'application/json' };
          if (secretToken) {
            headers['Authorization'] = `Bearer ${secretToken}`;
          }

          console.log(`Forwarding to webhook [${accountId}]: ${webhookUrl}`);
          const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(formatted)
          });
          const responseBody = await response.text();
          console.log(`Webhook response [${accountId}]: ${response.status} ${responseBody}`);
        } catch (error) {
          console.error(`Failed to forward to webhook [${accountId}]: ${error.message}`);
        }
      }
    });

    zaloService.client.listener.start();
  } else {
    console.error(`Zalo client listener not available for webhook setup on ${accountId}.`);
    if (typeof onFailure === 'function') onFailure();
  }
};
