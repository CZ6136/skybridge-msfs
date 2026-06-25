#include "LocalRecorder.h"

#include <chrono>
#include <iomanip>
#include <sstream>

namespace sky
{
    LocalRecorder::LocalRecorder(const AircraftIdentity& identity)
        : startedAt_(NowIso8601())
    {
        sessionDirectory_ = std::filesystem::current_path() / "flight-records" / MakeSessionId();
        std::filesystem::create_directories(sessionDirectory_);

        std::ofstream aircraft(sessionDirectory_ / "aircraft.json", std::ios::binary);
        aircraft << "{\n"
                 << "  \"title\": \"" << JsonEscape(identity.title) << "\",\n"
                 << "  \"atcType\": \"" << JsonEscape(identity.atcType) << "\",\n"
                 << "  \"atcModel\": \"" << JsonEscape(identity.atcModel) << "\"\n"
                 << "}\n";

        samples_.open(sessionDirectory_ / "samples.jsonl", std::ios::binary | std::ios::app);
        events_.open(sessionDirectory_ / "events.jsonl", std::ios::binary | std::ios::app);
    }

    LocalRecorder::~LocalRecorder()
    {
        if (samples_.is_open()) samples_.close();
        if (events_.is_open()) events_.close();
    }

    void LocalRecorder::AppendSample(const FlightSample& sample)
    {
        if (!samples_.is_open()) return;

        samples_ << "{"
                 << "\"timestamp\":\"" << NowIso8601() << "\","
                 << "\"phase\":\"" << JsonEscape(sample.phase) << "\","
                 << "\"latitude\":" << sample.latitude << ","
                 << "\"longitude\":" << sample.longitude << ","
                 << "\"altitudeFt\":" << sample.altitudeFt << ","
                 << "\"groundSpeedKt\":" << sample.groundSpeedKt << ","
                 << "\"verticalSpeedFpm\":" << sample.verticalSpeedFpm << ","
                 << "\"headingTrueDeg\":" << sample.headingTrueDeg << ","
                 << "\"onGround\":" << (sample.onGround ? "true" : "false") << ","
                 << "\"onAnyRunway\":" << (sample.onAnyRunway ? "true" : "false") << ","
                 << "\"gearHandlePosition\":" << sample.gearHandlePosition << ","
                 << "\"gearTotalPctExtended\":" << sample.gearTotalPctExtended << ","
                 << "\"flapsHandleIndex\":" << sample.flapsHandleIndex << ","
                 << "\"flapsLeftPercent\":" << sample.flapsLeftPercent << ","
                 << "\"flapsRightPercent\":" << sample.flapsRightPercent << ","
                 << "\"gForce\":" << sample.gForce << ","
                 << "\"enginesRunning\":" << (sample.enginesRunning ? "true" : "false")
                 << "}\n";
        samples_.flush();
    }

    void LocalRecorder::AppendEvent(const std::string& type, const std::string& severity, const std::string& message)
    {
        if (!events_.is_open()) return;

        events_ << "{"
                << "\"timestamp\":\"" << NowIso8601() << "\","
                << "\"type\":\"" << JsonEscape(type) << "\","
                << "\"severity\":\"" << JsonEscape(severity) << "\","
                << "\"message\":\"" << JsonEscape(message) << "\""
                << "}\n";
        events_.flush();
    }

    void LocalRecorder::WriteSummary(bool engineShutdownConfirmed)
    {
        std::ofstream summary(sessionDirectory_ / "summary.json", std::ios::binary);
        summary << "{\n"
                << "  \"startedAt\": \"" << startedAt_ << "\",\n"
                << "  \"endedAt\": \"" << NowIso8601() << "\",\n"
                << "  \"engineShutdownConfirmed\": " << (engineShutdownConfirmed ? "true" : "false") << "\n"
                << "}\n";
    }

    std::string LocalRecorder::ReadTextFile(const std::filesystem::path& path)
    {
        std::ifstream input(path, std::ios::binary);
        std::ostringstream oss;
        oss << input.rdbuf();
        return oss.str();
    }

    std::string LocalRecorder::NowIso8601()
    {
        const auto now = std::chrono::system_clock::now();
        const auto time = std::chrono::system_clock::to_time_t(now);
        std::tm tm{};
        localtime_s(&tm, &time);
        std::ostringstream oss;
        oss << std::put_time(&tm, "%Y-%m-%dT%H:%M:%S");
        return oss.str();
    }

    std::string LocalRecorder::MakeSessionId()
    {
        const auto now = std::chrono::system_clock::now();
        const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count();
        return "sky-" + std::to_string(ms);
    }

    std::string LocalRecorder::JsonEscape(const std::string& value)
    {
        std::ostringstream oss;
        for (const char ch : value)
        {
            switch (ch)
            {
            case '\\': oss << "\\\\"; break;
            case '"': oss << "\\\""; break;
            case '\n': oss << "\\n"; break;
            case '\r': oss << "\\r"; break;
            case '\t': oss << "\\t"; break;
            default: oss << ch; break;
            }
        }
        return oss.str();
    }
}
