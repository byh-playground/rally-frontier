// Field creatures: units no card, deck or sprite sheet has. A stage places them (campaign.js); UnitDefinition reads
// them beside the cards, so targeting, damage, movement and the match state treat them as any unit.
export const CREATURES = Object.freeze({
    // 검은 안개: 검은 가루가 뭉친 깜부기의 흑막, 캠페인 전용. 천천히 다가오며 혼자 있는 병사에게 속삭여 편을
    // 바꾼다(sim/capabilities/unit-whisper.js). 수치는 모두 초안이다. 판은 편대 선언의 `hp`·`whisperRadius`로
    // 약한 개체를 둔다.
    'black-fog': Object.freeze({
        unit: Object.freeze({
            requiresContactTerrain: true,
            name: '검은 안개',
            hp: 30000,
            atk: 6,
            range: 25,
            speed: 15,
            cooldownMs: 1500,
            size: 30,
            mass: 6400,
            sizeClass: 'heavy',
            role: 'bruiser',
            damageClass: 'melee',
            attackVisual: { sourceMotion: 'smash', travel: 'none', impact: 'light' },
            sight: 275,
            // Within `radius`, a soldier of the other side with no ally within `companionRadius` for `delayMs` in a
            // row changes side (distances in world units).
            whisper: Object.freeze({ radius: 150, companionRadius: 50, delayMs: 3000 }),
            // It plants a blight root where it walks (BlightField).
            rooting: Object.freeze({ plantEveryMs: 15000, maxRoots: 5 }),
            // It goes back to the nearest root when hurt and walks on when healed (FieldRetreat).
            retreat: Object.freeze({ retreatHp: 0.3, advanceHp: 0.9 }),
            // It is the blight itself, not a body the blight rules (Blight.mark).
            unblightable: true,
            // No hit throws it (UnitMotion).
            unshovable: true,
            // As a stage boss it stands on the ground from the start and dies at 0 health (BlightBoss).
            fieldBoss: true,
        }),
        visual: Object.freeze({
            family: 'grain',
            billboard: false,
            visualScale: 1,
            accent: [0.34, 0.22, 0.42, 1],
            fx: 'melee',
            husk: ['#553668', '#1a0f22'],
            // Drawn by its own picture, not by a unit sprite sheet (render/black-fog-look.js).
            look: 'black-fog',
        }),
    }),
});
