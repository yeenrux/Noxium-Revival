#include "dm.hpp"

namespace triggerbot {

static bool hit(uintptr_t character, rig::Type type, const visual::State& state, const visual::Vec3& origin, bool wall) {
    float x = state.width * 0.5f;
    float y = state.height * 0.5f;

    for (auto part : instance::children(character)) {
        if (!rig::bodyPart(instance::name(part), type))
            continue;

        basepart::Data data{};
        esp::Rect box{};
        if (!basepart::read(part, data) || !esp::partBox(data, state, box))
            continue;
        if (x >= box.x && x <= box.x + box.width && y >= box.y &&
            y <= box.y + box.height && (!wall || wallcheck::visible(origin, data.pos)))
            return true;
    }

    return false;
}

uintptr_t target(uintptr_t base) {
    auto local = localplayer::get();
    if (!memory::valid(local.player) || !memory::valid(local.cam))
        return false;

    const auto& trigger = config::current().triggerbot;
    const auto& aim = config::current().aimbot;
    bool share = trigger.shareAimbotChecks;
    bool team = share ? aim.teamcheck : trigger.teamcheck;
    bool friendcheck = share ? aim.friendcheck : trigger.friendcheck;
    bool alive = share ? aim.alivecheck : trigger.alivecheck;
    bool wall = share ? aim.wallcheck : trigger.wallcheck;
    bool forcefield = share ? aim.forcefieldcheck : trigger.forcefieldcheck;
    bool humanoids = share ? aim.humanoids : trigger.humanoids;

    visual::Vec3 origin{};
    if (wall && !memory::read(local.cam + Offsets::Camera::CFrame + 9 * sizeof(float), &origin, sizeof(origin)))
        return false;

    visual::State state{};
    if (!visual::state(base, state))
        return false;

    for (auto player : gov::players()) {
        if (player == local.player)
            continue;
        if (checks::skip(player, local.player, config::current().whitelist.aimbot, friendcheck, config::current().whitelist.aimbotUniversal))
            continue;

        auto character = gov::character(player);
        if (forcefield && instance::findFirstChildOfClass(character, "ForceField"))
            continue;
        auto humanoid = gov::humanoid(character);
        if (alive && !checks::alive(humanoid))
            continue;
        if (team && checks::sameTeam(player, local.player))
            continue;
        auto type = rig::type(humanoid);
        if (type != rig::Type::Unknown && hit(character, type, state, origin, wall))
            return player;
    }

    if (humanoids) {
        for (const auto& model : humanoids::models()) {
            if (model.inst == local.character)
                continue;
            if (forcefield && instance::findFirstChildOfClass(model.inst, "ForceField"))
                continue;
            if (alive && !checks::alive(model.humanoid))
                continue;
            if (hit(model.inst, model.type, state, origin, wall))
                return model.inst;
        }
    }

    return false;
}

}
