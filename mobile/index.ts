import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';
import { setup } from './webSetup';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
if (Platform.OS === 'web') {
  void setup().then(() => registerRootComponent(App)).catch(() => {
    document.getElementById('root')!.textContent = '브라우저 저장소를 열 수 없어요. 일반 창에서 다시 열거나 접속 주소와 보안 헤더를 확인해 주세요.';
  });
} else registerRootComponent(App);
