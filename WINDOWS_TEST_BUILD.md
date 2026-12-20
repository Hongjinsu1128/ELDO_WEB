# ELDORIA — Windows 1차 테스트 빌드

이 빌드는 설치 과정 없이 실행하는 Windows x64 휴대용 실행 파일(Portable EXE)을 목표로 합니다.

## 테스트 방법
1. GitHub Actions의 **Windows First Test Build** 실행이 완료될 때까지 기다립니다.
2. 성공한 실행의 Artifacts에서 `ELDORIA-Windows-First-Test` ZIP을 받습니다.
3. ZIP을 풀고 `ELDORIA-First-Test-...-Windows-x64.exe`를 실행합니다.

## 참고
- 첫 실행 시 Windows SmartScreen 경고가 표시될 수 있습니다. 서명되지 않은 테스트 빌드이기 때문입니다.
- 현재는 1차 실행성 테스트용입니다. 실제 플레이 안정성, 저장 데이터 호환성, 시각적 검수 완료를 의미하지 않습니다.
- 이 빌드는 x64 Windows를 대상으로 합니다.
