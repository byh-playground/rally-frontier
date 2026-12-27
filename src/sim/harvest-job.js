// This is a worker's assignment, never another copy of outpost stock.
export class HarvestJob {
    constructor(state, before) {
        Object.assign(this, state);
        if (before?.pointId === state.pointId && before?.retaliateId != null)
            this.retaliateId = before.retaliateId;
    }
    waitTurns(turns) {
        this.missedTurns += turns;
    }
    defendAgainst(sourceId) {
        this.retaliateId = sourceId;
    }
    clearAggressor() {
        delete this.retaliateId;
    }
}
