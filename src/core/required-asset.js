export class RequiredAsset {
    // A caller names the required file at the point where its load or validation can fail.
    static async requireAsset(url, load) {
        try {
            return await load();
        } catch (cause) {
            if (cause?.assetUrl) throw cause;
            const error = new Error(String(cause?.message || cause), { cause });
            error.assetUrl = String(url);
            throw error;
        }
    }
    // Retry only transient HTTP responses of immutable art reads. Callers still own
    // the original status message, parsing, dimensions and content checks.
    static async fetchArt(url, options) {
        for (const delay of [250, 750]) {
            const response = await fetch(url, options);
            if (![502, 503, 504].includes(response.status)) return response;
            await response.body?.cancel();
            await new Promise((resolve) => setTimeout(resolve, delay));
            options?.signal?.throwIfAborted();
        }
        return fetch(url, options);
    }
    static async fetchAsset(url, options) {
        const response = await RequiredAsset.fetchArt(url, options);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response;
    }
}
