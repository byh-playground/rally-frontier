const colors = ['#6cd6ff', '#ff847d'];
export function frame(sim) {
    const points = [];
    for (const p of sim.capturePoints) points.push(p.x, p.y, p.owner ?? -1, 0, 0);
    for (const b of sim.buildings) points.push(b.x, b.y, b.side, 1, b.hp / b.maxHp);
    for (const u of sim.units) points.push(u.x, u.y, u.side, 2, 0);
    for (const p of sim.projectiles) points.push(p.x, p.y, p.side, 3, 0);
    return { points: new Float32Array(points), tick: sim.tick };
}
export function draw(canvas, result, seconds) {
    const ctx = canvas.getContext('2d');
    const { frames, width, height, endTick, tps, stride } = result;
    const tick = Math.min(endTick, Math.floor(seconds * tps + 1e-7));
    const sample = tick === endTick ? frames.at(-1) : frames[Math.floor(tick / stride)];
    ctx.fillStyle = '#0c1725';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#eef4ed';
    ctx.fillText('쌀콩팡!', 36, 42);
    ctx.font = '18px monospace';
    ctx.fillText('TICK ' + sample.tick + ' / ' + endTick, 162, 41);
    const scale = Math.min((canvas.width - 108) / width, (canvas.height - 96) / height);
    ctx.save();
    ctx.translate((canvas.width - width * scale) / 2, 20 + (canvas.height - height * scale) / 2);
    ctx.fillStyle = '#233c39';
    ctx.fillRect(0, 0, width * scale, height * scale);
    ctx.strokeStyle = '#33514b';
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x += 300) {
        ctx.beginPath();
        ctx.moveTo(x * scale, 0);
        ctx.lineTo(x * scale, height * scale);
        ctx.stroke();
    }
    for (let y = 0; y <= height; y += 300) {
        ctx.beginPath();
        ctx.moveTo(0, y * scale);
        ctx.lineTo(width * scale, y * scale);
        ctx.stroke();
    }
    const polygon = (points) => {
        if (!points?.length) return;
        ctx.moveTo(points[0].x * scale, points[0].y * scale);
        for (const p of points) ctx.lineTo(p.x * scale, p.y * scale);
        ctx.closePath();
    };
    for (const layer of result.terrain?.layers ?? []) {
        ctx.beginPath();
        polygon(layer.points);
        polygon(layer.innerPoints);
        ctx.fillStyle = layer.level > 0 ? '#49654f' : '#1b3850';
        ctx.fill('evenodd');
        ctx.strokeStyle = '#719584';
        ctx.stroke();
    }
    for (const wall of result.terrain?.blockers ?? []) {
        ctx.beginPath();
        polygon(wall.points);
        ctx.fillStyle = '#15232c';
        ctx.fill();
    }
    const pts = sample.points;
    for (let i = 0; i < pts.length; i += 5) {
        const x = pts[i] * scale,
            y = pts[i + 1] * scale,
            side = pts[i + 2],
            type = pts[i + 3];
        ctx.fillStyle = type === 3 ? '#ffde64' : (colors[side] ?? '#cad3c5');
        ctx.lineWidth = type === 0 ? 3 : 1.4;
        ctx.strokeStyle = type === 0 ? ctx.fillStyle : '#0c1725';
        ctx.beginPath();
        if (type === 1) ctx.rect(x - 10, y - 10, 20, 20);
        else ctx.arc(x, y, type === 0 ? 24 : type === 2 ? 5 : 4, 0, Math.PI * 2);
        if (type !== 0) ctx.fill();
        ctx.stroke();
        if (type === 1) {
            ctx.fillStyle = '#0c1725';
            ctx.fillRect(x - 14, y - 19, 28, 5);
            ctx.fillStyle = colors[side] ?? '#cad3c5';
            ctx.fillRect(x - 13, y - 18, 26 * Math.max(0, Math.min(1, pts[i + 4])), 3);
        }
    }
    ctx.restore();
}
