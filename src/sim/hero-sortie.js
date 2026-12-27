// Slot metadata has a different lifetime from the Unit while it is airborne, deployed or dead.
export class HeroSortie {
    constructor(value) {
        Object.assign(this, value);
    }
    static start(sortieId) {
        return new HeroSortie({ sortieId, mode: 'advance', unitId: null });
    }
    toggle() {
        this.mode = this.mode === 'advance' ? 'return' : 'advance';
    }
    bind(id) {
        this.unitId = id;
    }
    defeat() {
        this.mode = 'dead';
        this.unitId = null;
    }
    static restore(sides) {
        for (const entries of sides)
            for (const [type, hero] of Object.entries(entries))
                if (hero) entries[type] = new HeroSortie(hero);
    }
}
