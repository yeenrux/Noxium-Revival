#include "dm.hpp"

extern "C" int start(void* rbx);

extern "C" void updateFrames(uintptr_t base) {
    auto* client = api::current();
    if (!client)
        return;
    auto& frames = client->frames;
    bool menu = false;
    bool open = localplayer::menuIsOpened(menu) && !menu;
    if (open && features::on(features::Name::Esp) && !config::current().chams.enabled)
        frames.frames = esp::frames(base);
    else
        frames.frames.clear();

    if (config::current().radar.enabled) {
        static int tick = 0;
        bool refresh = !radar::orbit() || radar::isDragging() || ((++tick) & 1);
        if (refresh) {
            auto snap = radar::update(base);
            std::lock_guard hold(client->radarLock);
            client->radar = std::move(snap);
        }
    } else {
        std::lock_guard hold(client->radarLock);
        client->radar = {};
    }

    if (!frames.frames.empty()) {
        frames.width = frames.frames[0].width;
        frames.height = frames.frames[0].height;
        return;
    }

    visual::State state{};
    if (config::current().fovcircle.enabled || config::current().radar.enabled)
        visual::state(base, state);
    frames.width = state.width;
    frames.height = state.height;
}

extern "C" float frameWidth(void) {
    auto* client = api::current();
    return client ? client->frames.width : 0.f;
}

extern "C" float frameHeight(void) {
    auto* client = api::current();
    return client ? client->frames.height : 0.f;
}

extern "C" bool useRbx(void* rbx) {
    api::bind(static_cast<api::Client*>(rbx));
    return api::ready();
}

extern "C" pid_t rbxPid() { return memory::machPid(); }
extern "C" uintptr_t rbxBase() { return memory::base(); }

extern "C" bool showOverlay() {
    bool menu = false;
    return (localplayer::menuIsOpened(menu) && !menu && features::on(features::Name::Esp) && !config::current().chams.enabled) || config::current().fovcircle.enabled || config::current().radar.enabled;
}

namespace overlay {

int run(bool) {
    return start(api::current());
}

}
