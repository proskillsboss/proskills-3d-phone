module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'POST only' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const action = String(body.action || '');
  const key = String(body.key || '').trim();

  try {
    if (action === 'download') {
      const rawUrl = String(body.url || '');
      let u;
      try { u = new URL(rawUrl); } catch { throw new Error('Некорректная ссылка STL'); }
      const host = u.hostname.toLowerCase();
      if (!(host.endsWith('.meshy.ai') || host === 'meshy.ai')) {
        throw new Error('Разрешены только файлы Meshy');
      }
      const r = await fetch(u.toString(), { redirect: 'follow' });
      if (!r.ok) throw new Error('Meshy file HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 40 * 1024 * 1024) throw new Error('STL слишком большой');
      res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
      res.setHeader('Content-Disposition', 'inline; filename="model.stl"');
      res.status(200).send(buf);
      return;
    }

    if (!key) throw new Error('Нет Meshy API key');
    if (key.length > 500) throw new Error('API key слишком длинный');

    const headers = {
      'Authorization': 'Bearer ' + key,
      'Content-Type': 'application/json'
    };

    if (action === 'create') {
      const images = Array.isArray(body.images) ? body.images : [];
      if (images.length < 1 || images.length > 4) throw new Error('Нужно от 1 до 4 фотографий');

      let total = 0;
      for (const img of images) {
        if (typeof img !== 'string' || !img.startsWith('data:image/')) throw new Error('Некорректное изображение');
        total += img.length;
      }
      if (total > 4_000_000) throw new Error('Фотографии слишком большие для отправки');

      const common = {
        ai_model: 'latest',
        should_texture: true,
        texture_model: 'meshy-7',
        target_formats: ['glb', 'stl', 'obj', 'usdz'],
        multi_view_thumbnails: true
      };

      const endpoint = images.length === 1
        ? 'https://api.meshy.ai/openapi/v2/image-to-3d'
        : 'https://api.meshy.ai/openapi/v2/multi-image-to-3d';

      const payload = images.length === 1
        ? { ...common, image_url: images[0] }
        : { ...common, image_urls: images };

      const r = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = data?.message || data?.task_error?.message || data?.error || ('Meshy HTTP ' + r.status);
        res.status(r.status).json({ ok: false, error: String(msg), data });
        return;
      }
      res.status(200).json({ ok: true, data });
      return;
    }

    if (action === 'status') {
      const taskId = String(body.taskId || '').trim();
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(taskId)) throw new Error('Некорректный ID задачи');
      const r = await fetch('https://api.meshy.ai/openapi/v2/tasks/' + encodeURIComponent(taskId), { headers });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = data?.message || data?.task_error?.message || data?.error || ('Meshy HTTP ' + r.status);
        res.status(r.status).json({ ok: false, error: String(msg), data });
        return;
      }
      res.status(200).json({ ok: true, data });
      return;
    }

    throw new Error('Неизвестная команда');
  } catch (e) {
    res.status(400).json({ ok: false, error: e?.message || 'Ошибка сервера' });
  }
};
