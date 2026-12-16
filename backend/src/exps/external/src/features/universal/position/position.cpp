#include "dm.hpp"
#include <cmath>
#include <algorithm>
#include <thread>
#include <chrono>

namespace position {

struct Anchor {
    std::array<float, 12> frame{};
};

static bool frame(std::array<float, 12>& out) {
    auto local = localplayer::get();
    if (!memory::valid(local.primitive) || !memory::read(local.primitive + Offsets::Primitive::CFrame, out.data(), sizeof(out)))
        return false;

    for (float value : out) {
        if (!std::isfinite(value))
            return false;
    }

    return true;
}

bool save() {
    auto* client = api::current();
    std::array<float, 12> saved{};
    if (!client || !frame(saved))
        return false;

    std::lock_guard hold(client->positionLock);
    client->savedPosition = saved;
    client->hasSavedPosition = true;
    return true;
}

bool teleport() {
    auto* client = api::current();
    if (!client)
        return false;

    std::array<float, 12> saved{};
    {
        std::lock_guard hold(client->positionLock);
        if (!client->hasSavedPosition)
            return false;
        saved = client->savedPosition;
    }

    auto local = localplayer::get();
    if (!memory::valid(local.primitive))
        return false;

    tasks::Frame target{};
    std::copy(saved.begin(), saved.end(), target.value);
    target.value[10] += 3.0f;
    return tasks::moveTo(local, target);
}

int run(bool) {
    auto* client = api::current();
    uint64_t epoch = 0;
    uintptr_t character = 0;
    uintptr_t workspace = 0;
    uintptr_t world = 0;
    std::vector<Anchor> safe;
    int target = -1;
    auto lastTry = std::chrono::steady_clock::time_point{};
    bool moved = false;
    uintptr_t slowHumanoid = 0;
    float walk = 0, walkCheck = 0;
    bool slowed = false;
    uintptr_t standHumanoid = 0;
    bool platform = false;
    bool standing = false;
    auto pauseUntil = std::chrono::steady_clock::time_point{};
    auto releaseStand = [&] {
        if (standing && memory::valid(standHumanoid))
            memory::write(standHumanoid + Offsets::Humanoid::PlatformStand, platform);
        standHumanoid = 0;
        standing = false;
    };
    auto resume = [&] {
        releaseStand();
        pauseUntil = {};
        if (!slowed)
            return;
        if (memory::valid(slowHumanoid)) {
            memory::write(slowHumanoid + Offsets::Humanoid::Walkspeed, walk);
            memory::write(slowHumanoid + Offsets::Humanoid::WalkspeedCheck, walkCheck);
        }
        slowHumanoid = 0;
        slowed = false;
    };
    auto stop = [&](uintptr_t humanoid) {
        if (!slowed || slowHumanoid != humanoid) {
            resume();
            if (!memory::read(humanoid + Offsets::Humanoid::Walkspeed, &walk, sizeof(walk)) || !memory::read(humanoid + Offsets::Humanoid::WalkspeedCheck, &walkCheck, sizeof(walkCheck)))
                return;
            slowHumanoid = humanoid;
            slowed = true;
        }
        memory::write(slowHumanoid + Offsets::Humanoid::Walkspeed, 0.0f);
        memory::write(slowHumanoid + Offsets::Humanoid::WalkspeedCheck, 0.0f);
    };

    while (true) {
        const auto& cfg = config::current().antivoid;
        if (!api::ready() || !cfg.enabled) {
            safe.clear();
            target = -1;
            lastTry = {};
            moved = false;
            client->rescuing = false;
            resume();
            workspace = 0;
            world = 0;
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
            continue;
        }

        if (epoch != client->epoch.load()) {
            epoch = client->epoch.load();
            character = 0;
            safe.clear();
            target = -1;
            lastTry = {};
            moved = false;
            client->rescuing = false;
            resume();
            workspace = 0;
            world = 0;
        }

        auto local = localplayer::get();
        if (!memory::valid(local.character) || !memory::valid(local.humanoid)) {
            safe.clear();
            target = -1;
            lastTry = {};
            moved = false;
            client->rescuing = false;
            resume();
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
            continue;
        }

        if (character != local.character) {
            character = local.character;
            safe.clear();
            target = -1;
            lastTry = {};
            moved = false;
            client->rescuing = false;
            resume();
        }

        float health = 0;
        bool gotHealth = memory::read(local.humanoid + Offsets::Humanoid::Health, &health, sizeof(health));
        if (cfg.enabled && gotHealth && health > 0 && memory::valid(local.primitive)) {
            if (!memory::valid(workspace))
                workspace = services::WorkspaceService();
            if (!memory::valid(world)) {
                if (memory::valid(workspace))
                    world = memory::read<uintptr_t>(workspace + Offsets::Workspace::World);
            }

            float destroyY = 0;
            uint32_t floor = 1792;
            visual::Vec3 pos{};
            bool readState = memory::valid(world) && memory::read(world + Offsets::World::FallenPartsDestroyHeight, &destroyY, sizeof(destroyY)) && memory::read(local.humanoid + Offsets::Humanoid::FloorMaterial, &floor, sizeof(floor)) && memory::read(local.primitive + Offsets::Primitive::Position, &pos, sizeof(pos));

            if (readState && std::isfinite(destroyY) && std::isfinite(pos.y)) {
                if (floor != 1792 && pos.y > destroyY + cfg.rescueDistance) {
                    bool add = safe.empty();
                    if (!safe.empty()) {
                        auto& last = safe.back().frame;
                        float x = pos.x - last[9], y = pos.y - last[10], z = pos.z - last[11];
                        add = x * x + y * y + z * z >= 16.0f;
                    }
                    if (add) {
                        Anchor anchor;
                        if (frame(anchor.frame)) {
                            safe.push_back(anchor);
                            if (safe.size() > 8)
                                safe.erase(safe.begin());
                        }
                    }
                    target = -1;
                    lastTry = {};
                    moved = false;
                    client->rescuing = false;
                    resume();
                } else if (pos.y <= destroyY + cfg.rescueDistance && !safe.empty() && !moved) {
                    client->rescuing = true;
                    stop(local.humanoid);
                    auto now = std::chrono::steady_clock::now();
                    if (pauseUntil.time_since_epoch().count() == 0) {
                        if (memory::read(local.humanoid + Offsets::Humanoid::PlatformStand, &platform, sizeof(platform))) {
                            standHumanoid = local.humanoid;
                            standing = true;
                            memory::write(standHumanoid + Offsets::Humanoid::PlatformStand, true);
                        }
                        pauseUntil = now + std::chrono::milliseconds(100);
                    }

                    if (now < pauseUntil) {
                        if (standing)
                            memory::write(standHumanoid + Offsets::Humanoid::PlatformStand, true);
                        memory::write(local.primitive + Offsets::Primitive::AssemblyLinearVelocity, visual::Vec3{});
                        memory::write(local.primitive + Offsets::Primitive::AssemblyAngularVelocity, visual::Vec3{});
                        std::this_thread::sleep_for(std::chrono::milliseconds(5));
                        continue;
                    }

                    releaseStand();
                    if (target < 0)
                        target = static_cast<int>(safe.size() - 1);

                    if (pos.y < safe[target].frame[10] - 5.0f && target > 0) {
                        --target;
                        lastTry = {};
                    }

                    float x = pos.x - safe[target].frame[9];
                    float y = pos.y - safe[target].frame[10];
                    float z = pos.z - safe[target].frame[11];
                    bool near = x * x + y * y + z * z <= 16.0f;

                    if (!near && (lastTry.time_since_epoch().count() == 0 || now - lastTry >= std::chrono::milliseconds(50))) {
                        tasks::Frame dest{};
                        std::copy(safe[target].frame.begin(), safe[target].frame.end(), dest.value);
                        dest.value[10] += 3.0f;
                        lastTry = now;
                        tasks::moveTo(local, dest);
                    }

                    if (near && floor != 1792) {
                        moved = true;
                        client->rescuing = false;
                        resume();
                    }
                }
            }
        } else {
            safe.clear();
            target = -1;
            lastTry = {};
            moved = false;
            client->rescuing = false;
            resume();
        }

        std::this_thread::sleep_for(std::chrono::milliseconds(cfg.enabled ? 5 : 50));
    }
}

}
