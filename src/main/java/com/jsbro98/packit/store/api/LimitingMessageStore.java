package com.jsbro98.packit.store.api;

public interface LimitingMessageStore extends MessageStore {
  int getMaxMessageLimit();
}
