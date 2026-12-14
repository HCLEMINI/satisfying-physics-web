/* Export the full run as a 1080x1920 MP4 using WebCodecs + mp4-muxer.
   The simulation is rerun from one ball in a separate world, rendered into a
   vertical composition, encoded with H.264 and downloaded locally. */
(function (SP) {
  'use strict';

  const WIDTH = 1080;
  const HEIGHT = 1920;
  const FPS = 30;
  const SUBSTEPS = 6;
  const MAX_SECONDS = 120;
  const TAIL_SECONDS = 2.5;
  const BITRATE = 8_000_000;

  function isSupported() {
    return !!(window.VideoEncoder && window.Mp4Muxer);
  }

  function drawExportFrame(ctx, world, renderer, sceneCanvas) {
    const broken = world.state === 'BROKEN';
    const st = world.getState();
    const balls = broken ? st.brokenBallCount : st.balls;
    const fill = broken ? st.maxFill : st.fill;

    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, '#05070f');
    bg.addColorStop(0.45, '#0a0f1e');
    bg.addColorStop(1, '#020308');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.save();
    ctx.strokeStyle = 'rgba(120,160,220,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= WIDTH; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= HEIGHT; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = broken ? '#ef4444' : '#e9eefb';
    ctx.font = 'bold 64px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(broken ? '边界破碎' : '挤压 · 分裂 · 破碎', WIDTH / 2, 220);

    ctx.fillStyle = broken ? 'rgba(251,113,133,0.9)' : '#22d3ee';
    ctx.font = '26px "Cascadia Code", "Consolas", monospace';
    ctx.fillText(broken ? 'BOUNDARY BROKEN' : 'SATISFYING PHYSICS', WIDTH / 2, 270);

    renderer.render(world, world.t);
    const sceneY = 420;
    ctx.drawImage(sceneCanvas, 0, sceneY, WIDTH, 1080);
    ctx.strokeStyle = 'rgba(34,211,238,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, sceneY + 18, WIDTH - 36, 1080 - 36);

    ctx.fillStyle = '#e9eefb';
    ctx.font = '34px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(
      '球数 ' + balls + '   面积 ' + (fill * 100).toFixed(1) + '%   分裂 ' + st.splits,
      WIDTH / 2, 1600
    );
    ctx.fillStyle = '#8b95ab';
    ctx.font = '26px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText('双刚体夹缝 · 面积非守恒增长 · 边界破碎', WIDTH / 2, 1660);
    ctx.fillStyle = 'rgba(139,149,171,0.65)';
    ctx.font = '22px "Cascadia Code", "Consolas", monospace';
    ctx.fillText('1080 × 1920 · 30 FPS', WIDTH / 2, 1800);
  }

  async function start(config, callbacks, signal) {
    if (!isSupported()) {
      throw new Error('当前浏览器不支持 WebCodecs 视频编码，请用 Chrome 或 Edge 打开。');
    }
    callbacks = callbacks || {};

    const cfg = JSON.parse(JSON.stringify(config));
    const world = new SP.World(cfg);

    const sceneCanvas = document.createElement('canvas');
    sceneCanvas.width = 1080;
    sceneCanvas.height = 1080;
    const renderer = new SP.Renderer(sceneCanvas);
    renderer.dpr = 1080 / 800;

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = WIDTH;
    exportCanvas.height = HEIGHT;
    const ctx = exportCanvas.getContext('2d');

    const codecs = ['avc1.640028', 'avc1.420028', 'avc1.4d0028'];
    let chosen = null;
    for (let i = 0; i < codecs.length; i++) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec: codecs[i],
          width: WIDTH,
          height: HEIGHT,
          bitrate: BITRATE,
          framerate: FPS
        });
        if (support.supported) { chosen = codecs[i]; break; }
      } catch (e) {
        // try the next profile
      }
    }
    if (!chosen) {
      throw new Error('当前浏览器不支持 1080×1920 的 H.264 编码，请用 Chrome 或 Edge 打开。');
    }

    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: WIDTH, height: HEIGHT },
      fastStart: 'in-memory'
    });
    let encoderError = null;
    const encoder = new VideoEncoder({
      output: function (chunk, meta) { muxer.addVideoChunk(chunk, meta); },
      error: function (e) { encoderError = e; }
    });
    encoder.configure({
      codec: chosen,
      width: WIDTH,
      height: HEIGHT,
      bitrate: BITRATE,
      framerate: FPS,
      avc: { format: 'avc' }
    });

    const dt = 1 / FPS;
    let frameIndex = 0;
    let tail = 0;

    while (world.t < MAX_SECONDS) {
      if (signal && signal.aborted) break;
      if (encoderError) throw encoderError;

      const scaledDt = dt * world.timeScale;
      for (let s = 0; s < SUBSTEPS; s++) {
        world.step(scaledDt / SUBSTEPS);
      }
      world.audioEvents.length = 0;

      if (world.state === 'BROKEN') tail += scaledDt;
      if (tail > TAIL_SECONDS) break;

      drawExportFrame(ctx, world, renderer, sceneCanvas);

      if (frameIndex % 15 === 0 && callbacks.onPreview) {
        callbacks.onPreview(exportCanvas);
      }

      const frame = new VideoFrame(exportCanvas, {
        timestamp: Math.round(frameIndex * 1e6 / FPS),
        duration: Math.round(1e6 / FPS)
      });
      encoder.encode(frame, { keyFrame: frameIndex % FPS === 0 });
      frame.close();
      frameIndex++;

      if (encoder.encodeQueueSize > 8) {
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
      if (frameIndex % 15 === 0) {
        const progress = Math.min(0.95, world.t / 60);
        if (callbacks.onProgress) callbacks.onProgress(progress, world);
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
    }

    if (signal && signal.aborted) {
      try { encoder.close(); } catch (e) { /* ignore */ }
      if (callbacks.onCancel) callbacks.onCancel();
      return;
    }

    await encoder.flush();
    muxer.finalize();
    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'satisfying-physics-' + Date.now() + '.mp4';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    if (callbacks.onDone) callbacks.onDone(blob);
  }

  SP.exporter = {
    isSupported: isSupported,
    start: start
  };
})(window.SP);
