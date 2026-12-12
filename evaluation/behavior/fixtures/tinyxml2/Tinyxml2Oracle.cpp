#include <iostream>
#include <vector>
#include "tinyxml2.h"
int main(int argc, char** argv) {
  for (int i=1; i<argc; ++i) {
    bool value=true;
    bool ok=tinyxml2::XMLUtil::ToBool(argv[i], &value);
    std::cout << (ok ? 1 : 0) << (value ? 1 : 0) << "\n";
  }
}
