#include "dm.hpp"
#include <cmath>

namespace desync {

void mark() {
    auto* client = api::current();
    if (!client)
        return;

    auto local = localplayer::get();
    visual::Vec3 pos{};
    if (!memory::valid(local.primitive) || !memory::read(local.primitive + Offsets::Primitive::Position, &pos, sizeof(pos)) || !std::isfinite(pos.x) || !std::isfinite(pos.y) || !std::isfinite(pos.z))
        return;

    std::lock_guard hold(client->desyncLock);
    client->desyncPosition = pos;
    client->hasDesyncPosition = true;
}

}
