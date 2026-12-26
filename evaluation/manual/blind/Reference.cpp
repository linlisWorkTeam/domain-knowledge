/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：用固定上游验证开发探针、双初值参考结果及七种错误实现。
 */
#include "tinyxml2.h"
#include <cctype>
#include <cstdio>
#include <iostream>
#include <string>

using tinyxml2::XMLUtil;

// 对同一字符串分别调用两个初值。错误实现独立给出返回位和写回值。
enum Variant { Original, NumbersOnly, WordsOnly, FoldCase, FullNumber, DecimalOnly, ClearOnFailure, ZeroIsTrue };

static bool convert(Variant variant, std::string s, bool* value) {
    if (variant == FoldCase) {
        for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    }
    if (variant == Original || variant == FoldCase || variant == ClearOnFailure) {
        const bool ok = XMLUtil::ToBool(s.c_str(), value);
        if (!ok && variant == ClearOnFailure) *value = false;
        return ok;
    }
    const char* p = s.c_str();
    int number = 0;
    const bool numeric = variant == DecimalOnly ? std::sscanf(p, "%d", &number) == 1 : XMLUtil::ToInt(p, &number);
    if (!numeric) return variant != NumbersOnly && XMLUtil::ToBool(p, value);
    if (variant == WordsOnly) return false;
    if (variant == FullNumber) {
        int end = -1;
        if (XMLUtil::IsPrefixHex(p)) std::sscanf(p, "%*x%n", &end);
        else std::sscanf(p, "%*d%n", &end);
        if (end != static_cast<int>(s.size())) return false;
    }
    *value = variant == ZeroIsTrue || number != 0;
    return true;
}

// 十六进制行协议保留空串、控制字符和尾部空格。
int main() {
    std::string hex;
    while (std::getline(std::cin, hex)) {
        std::string s;
        if (hex.size() % 2 || hex.size() > 128) return 2;
        for (size_t i = 0; i < hex.size(); i += 2) {
            const int byte = std::stoi(hex.substr(i, 2), nullptr, 16);
            if (byte < 1 || byte > 127) return 2;
            s += static_cast<char>(byte);
        }
        int n = 0;
        std::cout << (XMLUtil::ToInt(s.c_str(), &n) ? std::to_string(n) : "null");
        for (int v = Original; v <= ZeroIsTrue; ++v) {
            std::cout << ' ';
            for (bool initial : {false, true}) {
                bool value = initial;
                const bool ok = convert(static_cast<Variant>(v), s, &value);
                std::cout << ok << value;
            }
        }
        std::cout << '\n';
    }
}
