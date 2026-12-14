/* Export the full run as a 1080x1920 MP4 using WebCodecs + mp4-muxer.
   The simulation is rerun from one ball in a separate world, rendered into a
   vertical composition, encoded with H.264, given an AAC soundtrack rendered
   offline from the same synth events, and written straight to the file the
   user picked. Without a file picker the finished file is downloaded. */
(function (SP) {
  'use strict';

  const WIDTH = 1080;
  const HEIGHT = 1920;
  const FPS = 30;
  const SUBSTEPS = 6;
  const MAX_SECONDS = 120;
  const TAIL_SECONDS = 2.5;
  const BITRATE = 8_000_000;
  const AUDIO_SAMPLE_RATE = 44100;
  const AUDIO_CHANNELS = 1;
  const AUDIO_BITRATE = 96000;
  const AUDIO_SEGMENT_SECONDS = 5;
  const AUDIO_TAIL_SECONDS = 1.0;
  // Each queued frame stays a full 1080x1920 texture in the browser's GPU
  // process until it is encoded. Feeding faster than the encoder drains piles
  // up gigabytes, so the loop waits whenever the queue passes this limit.
  const ENCODER_QUEUE_LIMIT = 2;
  const AUDIO_QUEUE_LIMIT = 4;
  const MUX_CHUNK_BYTES = 1 << 20;

  function isSupported() {
    return !!(window.VideoEncoder && window.Mp4Muxer);
  }

  function fileName() {
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return 'satisfying-physics-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate())
      + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.mp4';
  }

  async function audioSupported() {
    if (!window.AudioEncoder || !window.OfflineAudioContext) return false;
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfChannels: AUDIO_CHANNELS,
        bitrate: AUDIO_BITRATE
      });
      return !!support.supported;
    } catch (e) {
      return false;
    }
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

  function tick() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  async function waitForEncoder(encoder, limit) {
    while (encoder.encodeQueueSize > limit && encoder.state !== 'closed') {
      await tick();
    }
  }

  // Offline rendering pulls every connected node once per 128-sample quantum,
  // including nodes that have not started yet, so one context for the whole
  // run costs (total nodes x total duration). Rendering in short segments, each
  // holding only the events that start inside it, and summing the segments
  // gives the same signal at a fraction of the work.
  async function renderSoundtrack(audioEvents, duration, onStatus) {
    const totalFrames = Math.ceil(AUDIO_SAMPLE_RATE * duration);
    const mix = new Float32Array(totalFrames);
    const segFrames = Math.round(AUDIO_SEGMENT_SECONDS * AUDIO_SAMPLE_RATE);
    const tailFrames = Math.ceil(AUDIO_TAIL_SECONDS * AUDIO_SAMPLE_RATE);
    const segments = Math.ceil(totalFrames / segFrames);
    let cursor = 0;

    for (let k = 0; k < segments; k++) {
      const startFrame = k * segFrames;
      const endFrame = Math.min(totalFrames, startFrame + segFrames);
      const length = Math.min(endFrame - startFrame + tailFrames, totalFrames - startFrame);
      const startT = startFrame / AUDIO_SAMPLE_RATE;

      const offline = new OfflineAudioContext({
        numberOfChannels: AUDIO_CHANNELS,
        length: length,
        sampleRate: AUDIO_SAMPLE_RATE
      });
      const master = offline.createGain();
      master.gain.value = 0.55;
      master.connect(offline.destination);
      const noise = SP.synth.makeNoise(offline);

      while (cursor < audioEvents.length && audioEvents[cursor].t * AUDIO_SAMPLE_RATE < endFrame) {
        const item = audioEvents[cursor++];
        const t = Math.max(0, Math.min(duration, item.t)) - startT;
        const ev = item.ev;
        if (ev.type === 'hit') {
          SP.synth.click(offline, master, noise, t, ev.strength, ev.hue);
        } else if (ev.type === 'split') {
          SP.synth.pop(offline, master, noise, t, ev.r, ev.hue);
        } else if (ev.type === 'crack') {
          SP.synth.crack(offline, master, noise, t);
        } else if (ev.type === 'boom') {
          SP.synth.boom(offline, master, noise, t);
        }
      }

      if (onStatus) onStatus('渲染音频 ' + Math.round(k / segments * 100) + '%');
      const buffer = await offline.startRendering();
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < channel.length; i++) mix[startFrame + i] += channel[i];
    }
    return mix;
  }

  async function encodeAudio(muxer, audioEvents, duration, callbacks) {
    if (!audioEvents.length) return;
    const mix = await renderSoundtrack(audioEvents, duration, callbacks.onStatus);

    let encoderError = null;
    const encoder = new AudioEncoder({
      output: function (chunk, meta) { muxer.addAudioChunk(chunk, meta); },
      error: function (e) { encoderError = e; }
    });
    encoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: AUDIO_SAMPLE_RATE,
      numberOfChannels: AUDIO_CHANNELS,
      bitrate: AUDIO_BITRATE
    });

    const chunkFrames = AUDIO_SAMPLE_RATE;
    for (let offset = 0; offset < mix.length; offset += chunkFrames) {
      const frames = Math.min(chunkFrames, mix.length - offset);
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfFrames: frames,
        numberOfChannels: AUDIO_CHANNELS,
        timestamp: Math.round(offset / AUDIO_SAMPLE_RATE * 1e6),
        data: mix.subarray(offset, offset + frames)
      });
      encoder.encode(audioData);
      audioData.close();
      await waitForEncoder(encoder, AUDIO_QUEUE_LIMIT);
      if (encoderError) throw encoderError;
    }
    await encoder.flush();
    encoder.close();
  }

  // `writable` is a FileSystemWritableFileStream from showSaveFilePicker; when
  // given, the MP4 is streamed to that file in chunks instead of being built
  // in memory.
  async function start(config, callbacks, signal, writable) {
    if (!isSupported()) {
      throw new Error('当前浏览器不支持 WebCodecs 视频编码，请用 Chrome 或 Edge 打开。');
    }
    callbacks = callbacks || {};
    const useFileStream = !!writable;

    const withAudio = await audioSupported();
    if (!withAudio && callbacks.onWarning) {
      callbacks.onWarning('当前浏览器不支持 AAC 音频，导出的视频将没有声音。');
    }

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

    const muxerConfig = {
      target: useFileStream
        ? new Mp4Muxer.FileSystemWritableFileStreamTarget(writable, { chunkSize: MUX_CHUNK_BYTES })
        : new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: WIDTH, height: HEIGHT },
      fastStart: useFileStream ? false : 'in-memory'
    };
    if (withAudio) {
      muxerConfig.audio = {
        codec: 'aac',
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfChannels: AUDIO_CHANNELS
      };
    }
    const muxer = new Mp4Muxer.Muxer(muxerConfig);

    let encoderError = null;
    let encoder = null;
    try {
      encoder = new VideoEncoder({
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
      const audioEvents = [];

      while (world.t < MAX_SECONDS) {
        if (signal && signal.aborted) break;
        if (encoderError) throw encoderError;

        const scaledDt = dt * world.timeScale;
        for (let s = 0; s < SUBSTEPS; s++) {
          world.step(scaledDt / SUBSTEPS);
        }

        if (withAudio && world.audioEvents.length) {
          let hitTaken = false;
          const videoTime = frameIndex / FPS;
          for (let i = 0; i < world.audioEvents.length; i++) {
            const ev = world.audioEvents[i];
            if (ev.type === 'hit') {
              if (hitTaken) continue;
              hitTaken = true;
            }
            audioEvents.push({ t: videoTime, ev: ev });
          }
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

        await waitForEncoder(encoder, ENCODER_QUEUE_LIMIT);

        if (frameIndex % 15 === 0) {
          const progress = Math.min(0.95, world.t / 60);
          if (callbacks.onProgress) callbacks.onProgress(progress, world);
          await tick();
        }
      }

      if (signal && signal.aborted) {
        try { encoder.close(); } catch (e) { /* ignore */ }
        if (useFileStream) {
          try { await writable.abort(); } catch (e) { /* ignore */ }
        }
        if (callbacks.onCancel) callbacks.onCancel();
        return;
      }

      await encoder.flush();
      encoder.close();

      if (withAudio && audioEvents.length) {
        await encodeAudio(muxer, audioEvents, frameIndex / FPS, callbacks);
      }

      if (callbacks.onStatus) callbacks.onStatus('封装视频…');
      await muxer.finalize();

      if (useFileStream) {
        await writable.close();
        if (callbacks.onDone) callbacks.onDone(null);
        return;
      }

      const buffer = muxer.target.buffer;
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      if (callbacks.onDone) callbacks.onDone(blob);
    } catch (err) {
      try { if (encoder && encoder.state !== 'closed') encoder.close(); } catch (e) { /* ignore */ }
      if (useFileStream) {
        try { await writable.abort(); } catch (e) { /* ignore */ }
      }
      throw err;
    }
  }

  SP.exporter = {
    isSupported: isSupported,
    fileName: fileName,
    start: start
  };
})(window.SP);
