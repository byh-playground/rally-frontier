// A unit owns a saved route; navigation owns searches and obstacle queries.
export class UnitRoute {
    constructor(state) {
        Object.assign(this, state);
    }
    advance(index) {
        this.index = index;
    }
    acceptLayout(layout) {
        this.layout = layout;
    }
}
